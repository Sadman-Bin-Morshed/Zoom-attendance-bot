'use strict';

const { BOT_NAME, JOIN_TIMEOUT_MS } = require('../config/constants');
const { NAME_INPUT, JOIN_BUTTON, CONSENT_BUTTON } = require('../config/selectors');
const { getZoomContext } = require('../browser/zoomContext');
const log = require('../services/logger');

/**
 * Accepts any of these and produces a meeting ID plus passcode:
 *   https://us05web.zoom.us/j/12345678901?pwd=abc
 *   us05web.zoom.us/j/12345678901          (no scheme)
 *   https://app.zoom.us/wc/join/12345678901
 *   123 4567 8901                          (spaced ID, used to build a bad URL)
 *   12345678901
 */
function parseMeetingInput(input, passcodeInput) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('No meeting link or meeting ID was given.');

  let passcode = String(passcodeInput || '').trim();
  let meetingId = null;

  const looksLikeUrl = /zoom\.us/i.test(raw) || /^https?:\/\//i.test(raw);

  if (looksLikeUrl) {
    if (!/zoom\.us/i.test(raw)) {
      throw new Error(`That link is not a zoom.us address: ${raw}`);
    }
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const url = new URL(withScheme);
      const match = url.pathname.match(/\/(?:j|s|wc\/join|wc)\/(\d{9,12})/);
      if (match) meetingId = match[1];
      passcode = url.searchParams.get('pwd') || passcode;
    } catch (_) {
      throw new Error(`Could not read that Zoom link: ${raw}`);
    }
  }

  if (!meetingId) {
    // "123 4567 8901" and "123-4567-8901" both reduce to a usable ID.
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 9 && digits.length <= 12) meetingId = digits;
  }

  if (!meetingId) {
    throw new Error(`Could not find a 9-12 digit Zoom meeting ID in: ${raw}`);
  }

  return { meetingId, passcode };
}

function buildJoinUrl({ meetingId, passcode }) {
  const base = `https://app.zoom.us/wc/join/${meetingId}`;
  if (!passcode) return base;
  return `${base}?pwd=${encodeURIComponent(passcode)}`;
}

// The passcode is a shared secret; it must never be printed in full.
function maskJoinUrl({ meetingId, passcode }) {
  const base = `https://app.zoom.us/wc/join/${meetingId}`;
  return passcode ? `${base}?pwd=***` : base;
}

async function dismissConsent(ctx) {
  try {
    const button = await ctx.$(CONSENT_BUTTON);
    if (button) await button.click({ timeout: 3000 });
  } catch (_) {
    // Not shown.
  }
}

async function fillNameAndJoin(page, botName) {
  const ctx = await getZoomContext(page);
  try {
    const input = await ctx.waitForSelector(NAME_INPUT, { timeout: 10000 });
    if (!input) return false;

    log.info(`Entering display name: "${botName}"`);
    await input.fill(botName);
    await page.waitForTimeout(400);

    const joinButton = await ctx.$(JOIN_BUTTON);
    if (joinButton) {
      await joinButton.click();
    } else {
      await page.keyboard.press('Enter');
    }
    return true;
  } catch (_) {
    log.info('No guest-name prompt; the saved Zoom profile is signed in.');
    return false;
  }
}

async function detectMeetingState(ctx) {
  try {
    return await ctx.evaluate(() => {
      const bodyText = (document.body && document.body.innerText) || '';
      if (/host will let you in soon|please wait, the meeting host/i.test(bodyText)) {
        return 'waiting-room';
      }
      const controls = Array.from(document.querySelectorAll('button, [role="button"]'));
      const inMeeting = controls.some(control => {
        const label = (control.getAttribute('aria-label') || '').toLowerCase();
        const text = (control.textContent || '').toLowerCase();
        return (
          label.includes('participant') ||
          text.includes('participant') ||
          label.includes('leave') ||
          label.includes('end meeting')
        );
      });
      return inMeeting ? 'in-meeting' : 'unknown';
    });
  } catch (_) {
    return 'unknown';
  }
}

/** Opens the meeting and waits until the in-meeting controls are present. */
async function joinMeeting(page, { url, meetingId, passcode, botName = BOT_NAME } = {}) {
  const meeting = parseMeetingInput(url || meetingId, passcode);
  log.step(`Opening ${maskJoinUrl(meeting)}`);

  await page.goto(buildJoinUrl(meeting), { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2500);

  await dismissConsent(await getZoomContext(page));
  await fillNameAndJoin(page, botName);

  log.step('Waiting to be let into the meeting room.');

  const deadline = Date.now() + JOIN_TIMEOUT_MS;
  let announcedWaitingRoom = false;

  while (Date.now() < deadline) {
    const ctx = await getZoomContext(page);
    const state = await detectMeetingState(ctx);

    if (state === 'in-meeting') {
      log.ok('Inside the meeting room.');
      return { meetingId: meeting.meetingId };
    }
    if (state === 'waiting-room' && !announcedWaitingRoom) {
      announcedWaitingRoom = true;
      log.info('In the waiting room. The host needs to admit the bot.');
    }
    await page.waitForTimeout(1500);
  }

  throw new Error(
    `Timed out after ${Math.round(JOIN_TIMEOUT_MS / 1000)}s waiting to enter the meeting. ` +
      'If a waiting room is enabled, the host has to admit the bot.'
  );
}

module.exports = { joinMeeting, parseMeetingInput, buildJoinUrl, maskJoinUrl };
