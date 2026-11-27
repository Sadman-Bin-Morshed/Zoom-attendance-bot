'use strict';

// Builds the dashboard as an array of lines. Deliberately pure: it takes a
// plain state object and returns strings, so the whole layout can be tested
// without a terminal attached.

const { fit, padEnd, padStart, truncate, visibleLength } = require('./text');

const MIN_WIDTH = 48;
const BAR_WIDTH = 16;

function clockOf(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function elapsedOf(from, to) {
  const seconds = Math.max(0, Math.floor((to - from) / 1000));
  const pad = n => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const body = `${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
  return hours > 0 ? `${hours}:${body}` : body;
}

function rule(theme, width) {
  return theme.dim(theme.glyphs.horizontal.repeat(Math.max(0, width)));
}

/** A titled box: the title sits in the top border, as modern TUIs tend to. */
function boxTop(theme, width, title) {
  const { topLeft, topRight, horizontal } = theme.glyphs;
  if (!title) return theme.dim(topLeft + horizontal.repeat(Math.max(0, width - 2)) + topRight);
  const label = ` ${title} `;
  const fill = Math.max(0, width - 2 - label.length - 1);
  return theme.dim(`${topLeft}${horizontal}`) + theme.muted(label) + theme.dim(horizontal.repeat(fill) + topRight);
}

function boxBottom(theme, width) {
  const { bottomLeft, bottomRight, horizontal } = theme.glyphs;
  return theme.dim(bottomLeft + horizontal.repeat(Math.max(0, width - 2)) + bottomRight);
}

function boxRow(theme, width, content) {
  const inner = width - 4;
  return `${theme.dim(theme.glyphs.vertical)} ${fit(content, inner)} ${theme.dim(theme.glyphs.vertical)}`;
}

function bar(theme, ratio, width = BAR_WIDTH) {
  const filled = Math.max(0, Math.min(width, Math.round(ratio * width)));
  const tone = ratio >= 0.75 ? theme.ok : ratio >= 0.4 ? theme.warn : theme.danger;
  return tone(theme.glyphs.barFull.repeat(filled)) + theme.dim(theme.glyphs.barEmpty.repeat(width - filled));
}

const PHASES = {
  starting: { label: 'Starting', tone: 'muted' },
  joining: { label: 'Joining', tone: 'warn' },
  waiting: { label: 'Waiting to be admitted', tone: 'warn' },
  'in-meeting': { label: 'In the meeting', tone: 'ok' },
  working: { label: 'Capturing', tone: 'accent' },
  leaving: { label: 'Leaving', tone: 'muted' },
  ended: { label: 'Meeting ended', tone: 'muted' },
};

function header(theme, state, width) {
  const title = theme.bold(theme.accent('zoom-attendance-bot'));
  const label = state.label ? `  ${theme.muted(theme.glyphs.arrow)} ${theme.bold(state.label)}` : '';
  const clock = theme.muted(clockOf(state.now));
  const left = `${title}${label}`;
  const gap = Math.max(1, width - 4 - visibleLength(left) - visibleLength(clock));
  return [
    boxTop(theme, width),
    boxRow(theme, width, `${left}${' '.repeat(gap)}${clock}`),
    boxBottom(theme, width),
  ];
}

function statusLine(theme, state, width) {
  const phase = PHASES[state.phase] || PHASES.starting;
  const tone = theme[phase.tone] || theme.plain;
  const dot = tone(theme.glyphs.dot);
  const parts = [
    `${dot} ${tone(phase.label)}`,
    theme.muted(`as "${state.botName}"`),
    theme.muted(`elapsed ${elapsedOf(state.startedAt, state.now)}`),
  ];
  return fit(`  ${parts.join(theme.dim('   '))}`, width);
}

function sectionTable(theme, state, width) {
  const lines = [];
  const rows = state.sections || [];

  const nameWidth = Math.max(10, ...rows.map(row => String(row.name || 'unassigned').length));
  const head =
    '  ' +
    theme.muted(padEnd('SECTION', nameWidth + 2)) +
    theme.muted(padStart('PRESENT', 8)) +
    theme.muted(padStart('ABSENT', 8)) +
    '   ' +
    theme.muted('RATE');
  lines.push(fit(head, width));

  let totalPresent = 0;
  let totalAbsent = 0;

  for (const row of rows) {
    const name = row.name || theme.muted('unassigned');
    // absent === null means there is no expected count for this group, as for
    // students with no section. Showing them at 100% would be meaningless.
    const expected = row.absent === null ? null : row.present + row.absent;
    totalPresent += row.present;
    totalAbsent += row.absent || 0;

    const rate =
      expected > 0
        ? `${bar(theme, row.present / expected)} ${padStart(`${Math.round((row.present / expected) * 100)}%`, 4)}`
        : theme.dim('not on the class list');

    lines.push(
      fit(
        '  ' +
          padEnd(row.name ? theme.bold(name) : name, nameWidth + 2) +
          padStart(theme.ok(String(row.present)), 8) +
          padStart(
            row.absent === null ? theme.dim('-') : row.absent > 0 ? theme.danger(String(row.absent)) : theme.dim('0'),
            8
          ) +
          '   ' +
          rate,
        width
      )
    );
  }

  if (rows.length === 0) {
    lines.push(fit(`  ${theme.dim('nothing captured yet')}`, width));
    return lines;
  }

  lines.push(fit('  ' + rule(theme, Math.min(width - 4, nameWidth + 2 + 16 + 3 + BAR_WIDTH + 5)), width));
  const retake = state.retake > 0 ? theme.warn(`  ${state.retake} retake/recourse`) : '';
  lines.push(
    fit(
      '  ' +
        padEnd(theme.muted('TOTAL'), nameWidth + 2) +
        padStart(theme.bold(theme.ok(String(totalPresent))), 8) +
        padStart(totalAbsent > 0 ? theme.bold(theme.danger(String(totalAbsent))) : theme.dim('0'), 8) +
        retake,
      width
    )
  );
  return lines;
}

function facts(theme, state, width) {
  const captured = (state.snaps || []).join(', ');
  const lines = [
    fit(
      `  ${theme.muted(padEnd('Snapshots', 11))}${theme.bold(String((state.snaps || []).length))}` +
        (captured ? theme.dim(`   captured ${captured}`) : ''),
      width
    ),
  ];
  if (state.workbook) {
    lines.push(fit(`  ${theme.muted(padEnd('Workbook', 11))}${theme.dim(truncate(state.workbook, width - 15))}`, width));
  }
  return lines;
}

function activity(theme, state, width, rowsAvailable) {
  if (rowsAvailable < 3) return [];
  const entries = (state.log || []).slice(-(rowsAvailable - 2));
  const lines = [boxTop(theme, width, 'activity')];

  const tones = { ok: theme.ok, warn: theme.warn, error: theme.danger, info: theme.muted };
  for (const entry of entries) {
    const tone = tones[entry.level] || theme.plain;
    lines.push(boxRow(theme, width, `${theme.dim(entry.time)}  ${tone(entry.text)}`));
  }
  for (let i = entries.length; i < rowsAvailable - 2; i += 1) {
    lines.push(boxRow(theme, width, ''));
  }
  lines.push(boxBottom(theme, width));
  return lines;
}

function footer(theme, state, width) {
  if (state.mode === 'prompt') {
    return fit(
      `  ${theme.accent(state.promptLabel || 'input')}${theme.dim(':')} ${state.promptValue || ''}` +
        `${theme.invert(' ')}   ${theme.dim('enter to confirm, esc to cancel')}`,
      width
    );
  }
  const keys = state.keys || [];
  const rendered = keys
    .map(key => `${theme.bold(theme.accent(key.key))} ${theme.muted(key.label)}`)
    .join(theme.dim('   '));
  return fit(`  ${rendered}`, width);
}

/**
 * Composes the whole frame. Returns exactly `state.height` lines so the screen
 * can be diffed line by line.
 */
function buildFrame(state) {
  const theme = state.theme;
  const width = Math.max(MIN_WIDTH, state.width || 80);
  const height = Math.max(12, state.height || 24);

  const top = [...header(theme, state, width), '', statusLine(theme, state, width), ''];
  const middle = [...sectionTable(theme, state, width), '', ...facts(theme, state, width), ''];
  const bottom = [footer(theme, state, width)];
  if (state.message) bottom.unshift(fit(`  ${theme.warn(state.message)}`, width), '');

  const used = top.length + middle.length + bottom.length;
  const logRows = Math.max(0, height - used - 1);
  const log = activity(theme, state, width, logRows);

  const frame = [...top, ...middle, ...log, ...bottom];
  while (frame.length < height) frame.push('');
  return frame.slice(0, height).map(line => (line === '' ? '' : line));
}

module.exports = { buildFrame, clockOf, elapsedOf, bar, PHASES };
