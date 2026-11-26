'use strict';

const path = require('path');
const { EXPORTS_DIR } = require('../settings');
const {
  PARTICIPANT_NAME_ROWS,
  PARTICIPANTS_PANEL,
  LIST_SCROLLERS,
  DIALOG_CONTAINERS,
} = require('./selectors');
const { getZoomContext } = require('./frame');
const { IN_MEETING, WAITING_ROOM } = require('../attendance/groups');
const { localFileStamp } = require('../util/local-time');
const log = require('../util/log');

const MAX_SCROLL_ROUNDS = 120;

/**
 * Only dismisses popups that sit inside a modal/dialog container. The previous
 * version clicked any button on the page whose text was "OK" or "Accept",
 * which could press controls that were never meant to be pressed.
 */
async function dismissBlockingDialogs(ctx) {
  try {
    return await ctx.evaluate(
      ({ dialogSelector, allowed }) => {
        const clicked = [];
        document.querySelectorAll(dialogSelector).forEach(dialog => {
          dialog.querySelectorAll('button, [role="button"]').forEach(button => {
            const label = (button.getAttribute('aria-label') || button.textContent || '')
              .trim()
              .toLowerCase();
            if (allowed.includes(label)) {
              button.click();
              clicked.push(label);
            }
          });
        });
        return clicked;
      },
      {
        dialogSelector: DIALOG_CONTAINERS,
        allowed: ['got it', 'ok, got it', 'close', 'dismiss', 'continue without audio'],
      }
    );
  } catch (_) {
    return [];
  }
}

/** Zoom shows the headcount on the Participants control, e.g. "Participants (92)". */
async function readExpectedCount(ctx) {
  try {
    return await ctx.evaluate(() => {
      const sources = Array.from(document.querySelectorAll('button, [role="button"], h1, h2, h3, span'))
        .map(el => (el.getAttribute('aria-label') || el.textContent || '').trim())
        .filter(text => /participant/i.test(text));
      for (const text of sources) {
        const match = text.match(/participants?\D{0,4}(\d{1,4})/i);
        if (match) return Number.parseInt(match[1], 10);
      }
      return null;
    });
  } catch (_) {
    return null;
  }
}

async function openParticipantsPanel(ctx, page) {
  const alreadyOpen = (await ctx.$$(PARTICIPANT_NAME_ROWS)).length > 0;
  if (alreadyOpen) return true;

  log.info('Opening the participants panel.');

  // Nudge the pointer so the auto-hiding toolbar appears.
  try {
    await page.mouse.move(800, 500);
    await page.waitForTimeout(150);
    await page.mouse.move(800, 980);
    await page.waitForTimeout(350);
  } catch (_) {
    // Headless pointer moves can be refused; the DOM click below still works.
  }

  const clicked = await ctx.evaluate(() => {
    const controls = Array.from(document.querySelectorAll('button, [role="button"]'));
    const target = controls.find(control => {
      const label = (control.getAttribute('aria-label') || '').toLowerCase();
      const text = (control.textContent || '').toLowerCase();
      return label.includes('participant') || text.includes('participant');
    });
    if (target) {
      target.click();
      return true;
    }
    return false;
  });

  if (!clicked) {
    try {
      await page.keyboard.press('Alt+KeyU');
    } catch (_) {
      // Shortcut unavailable.
    }
  }

  try {
    await ctx.waitForSelector(PARTICIPANT_NAME_ROWS, { timeout: 6000 });
    return true;
  } catch (_) {
    log.warn('Participant rows did not appear on the first try; retrying once.');
    await ctx.evaluate(() => {
      const controls = Array.from(document.querySelectorAll('button, [role="button"]'));
      const target = controls.find(
        control =>
          (control.getAttribute('aria-label') || '').toLowerCase().includes('participant') ||
          (control.textContent || '').toLowerCase().includes('participant')
      );
      if (target) target.click();
    });
    await page.waitForTimeout(2000);
    return (await ctx.$$(PARTICIPANT_NAME_ROWS)).length > 0;
  }
}

// Serialised into the page: finds the element that actually scrolls the roster.
const FIND_SCROLLER_SOURCE = `
  function findScroller(scrollerSelectors, panelSelector) {
    for (const selector of scrollerSelectors) {
      const el = document.querySelector(selector);
      if (el && el.scrollHeight > el.clientHeight + 20) return el;
    }
    const panel = document.querySelector(panelSelector) || document.body;
    const candidates = Array.from(panel.querySelectorAll('*')).filter(
      el => el.scrollHeight > el.clientHeight + 20 && el.clientHeight > 60
    );
    candidates.sort((a, b) => b.scrollHeight - a.scrollHeight);
    return candidates[0] || null;
  }
`;

/**
 * THE IMPORTANT FIX. The roster list is virtualised: only the rows in view
 * exist in the DOM. The old code never reset the scroll position, so a second
 * snapshot started from wherever the previous one had left off, saw only the
 * last screenful, found nothing new three times and stopped. That is why four
 * snapshots taken 33 seconds apart recorded 89, 24, 24 and 90 people.
 */
async function resetScroll(ctx) {
  try {
    return await ctx.evaluate(
      ({ scrollerSelectors, panelSelector, source }) => {
        // eslint-disable-next-line no-new-func
        const findScroller = new Function(`${source}; return findScroller;`)();
        const scroller = findScroller(scrollerSelectors, panelSelector);
        if (!scroller) return false;
        scroller.scrollTop = 0;
        return true;
      },
      { scrollerSelectors: LIST_SCROLLERS, panelSelector: PARTICIPANTS_PANEL, source: FIND_SCROLLER_SOURCE }
    );
  } catch (_) {
    return false;
  }
}

/**
 * Reads the rows currently in the DOM, tagging each with the section heading it
 * falls under so waiting-room people are not counted as attending.
 */
async function readVisibleRows(ctx) {
  try {
    return await ctx.evaluate(
      ({ nameSelector, panelSelector, inMeeting, waitingRoom }) => {
        const panel = document.querySelector(panelSelector) || document.body;
        const walker = document.createTreeWalker(panel, NodeFilter.SHOW_ELEMENT);
        const rows = [];
        let group = inMeeting;

        while (walker.nextNode()) {
          const el = walker.currentNode;
          const className = el.getAttribute && (el.getAttribute('class') || '');

          if (/section|header|title|waiting/i.test(className)) {
            const text = (el.textContent || '').trim().slice(0, 60);
            if (/waiting\s*room/i.test(text)) group = waitingRoom;
            else if (/in\s*(the\s*)?meeting/i.test(text)) group = inMeeting;
          }

          if (el.matches && el.matches(nameSelector)) {
            const text = (el.textContent || '').trim();
            if (text) rows.push({ raw: text, group });
          }
        }

        // Structural fallback for markup the name selectors do not cover.
        if (rows.length === 0) {
          const items = panel.querySelectorAll(
            '.participants-item__item-layout, .participants-li, [role="listitem"], .ReactVirtualized__Grid__innerScrollContainer > div'
          );
          items.forEach(item => {
            const aria = item.getAttribute('aria-label');
            if (aria) {
              rows.push({ raw: aria.split(',')[0].trim(), group: inMeeting });
              return;
            }
            const span = item.querySelector('span');
            if (span && span.textContent.trim()) {
              rows.push({ raw: span.textContent.trim(), group: inMeeting });
            }
          });
        }

        return rows;
      },
      {
        nameSelector: PARTICIPANT_NAME_ROWS,
        panelSelector: PARTICIPANTS_PANEL,
        inMeeting: IN_MEETING,
        waitingRoom: WAITING_ROOM,
      }
    );
  } catch (_) {
    return [];
  }
}

async function scrollStep(ctx) {
  try {
    return await ctx.evaluate(
      ({ scrollerSelectors, panelSelector, source }) => {
        // eslint-disable-next-line no-new-func
        const findScroller = new Function(`${source}; return findScroller;`)();
        const scroller = findScroller(scrollerSelectors, panelSelector);
        if (!scroller) return { moved: false, atBottom: true };

        const before = scroller.scrollTop;
        scroller.scrollTop = before + Math.max(120, Math.floor(scroller.clientHeight * 0.8));
        const after = scroller.scrollTop;

        return {
          moved: after > before,
          atBottom: after + scroller.clientHeight >= scroller.scrollHeight - 4,
        };
      },
      { scrollerSelectors: LIST_SCROLLERS, panelSelector: PARTICIPANTS_PANEL, source: FIND_SCROLLER_SOURCE }
    );
  } catch (_) {
    return { moved: false, atBottom: true };
  }
}

async function saveDiagnostics(page, ctx) {
  const target = path.join(EXPORTS_DIR, `debug_${localFileStamp()}.png`);
  try {
    await page.screenshot({ path: target, fullPage: true });
    log.warn(`Captured nobody. Debug screenshot: ${target}`);
  } catch (_) {
    log.warn('Captured nobody, and the debug screenshot could not be saved.');
  }
  try {
    const info = await ctx.evaluate(() => ({
      url: window.location.href,
      controls: Array.from(document.querySelectorAll('button'))
        .map(b => b.getAttribute('aria-label') || b.textContent.trim())
        .filter(Boolean)
        .slice(0, 20),
    }));
    log.warn(`Page: ${info.url}`);
    log.warn(`Controls seen: ${info.controls.join(' | ') || 'none'}`);
  } catch (_) {
    // Context gone.
  }
}

/**
 * Takes one snapshot of the roster. Always starts from the top of the list.
 */
async function scrapeParticipants(page) {
  const ctx = await getZoomContext(page);

  const dismissed = await dismissBlockingDialogs(ctx);
  if (dismissed.length) log.info(`Dismissed dialog button(s): ${dismissed.join(', ')}`);

  await openParticipantsPanel(ctx, page);

  const expected = await readExpectedCount(ctx);
  await resetScroll(ctx);
  await page.waitForTimeout(250);

  const seen = new Map();
  let unchangedRounds = 0;
  let previousSize = 0;

  for (let round = 0; round < MAX_SCROLL_ROUNDS; round += 1) {
    const rows = await readVisibleRows(ctx);
    for (const row of rows) {
      if (!row || !row.raw) continue;
      seen.set(`${row.group}::${row.raw}`, { raw: row.raw, group: row.group });
    }

    const { moved, atBottom } = await scrollStep(ctx);

    if (seen.size === previousSize) {
      unchangedRounds += 1;
    } else {
      unchangedRounds = 0;
      previousSize = seen.size;
    }

    // Stop only once the list is genuinely at the bottom, or it stopped moving
    // and nothing new has turned up for several rounds.
    if (atBottom && unchangedRounds >= 2) break;
    if (!moved && unchangedRounds >= 4) break;

    await page.waitForTimeout(220);
  }

  const entries = [...seen.values()];
  if (entries.length === 0) await saveDiagnostics(page, ctx);

  const inMeeting = entries.filter(e => e.group !== WAITING_ROOM).length;
  const waiting = entries.length - inMeeting;
  log.ok(
    `Captured ${inMeeting} in the meeting` +
      (waiting ? ` and ${waiting} in the waiting room` : '') +
      (expected ? ` (Zoom reports ${expected})` : '')
  );

  return { entries, expected, capturedAt: new Date() };
}

module.exports = { scrapeParticipants };
