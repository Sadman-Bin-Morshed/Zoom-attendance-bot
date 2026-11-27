'use strict';

// Width-aware string helpers. Everything the TUI draws carries colour escapes,
// which take up no screen columns, so padding and truncating have to count
// visible characters rather than string length.

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;

function stripAnsi(text) {
  return String(text).replace(ANSI, '');
}

function visibleLength(text) {
  return stripAnsi(text).length;
}

/** Cuts to `limit` visible characters, never through an escape sequence. */
function truncate(text, limit, ellipsis = '…') {
  const source = String(text);
  if (visibleLength(source) <= limit) return source;
  if (limit <= 0) return '';

  const keep = Math.max(0, limit - ellipsis.length);
  let out = '';
  let seen = 0;
  let index = 0;

  while (index < source.length && seen < keep) {
    const escape = source.slice(index).match(/^\x1b\[[0-9;]*m/);
    if (escape) {
      out += escape[0];
      index += escape[0].length;
      continue;
    }
    out += source[index];
    index += 1;
    seen += 1;
  }

  // Carry over any escapes from the cut-off tail, then make sure colour is
  // switched off: a truncated line must not bleed into the rest of the screen.
  const rest = source.slice(index).match(ANSI);
  const body = `${out}${ellipsis}${rest ? rest.join('') : ''}`;
  if (!body.includes('\x1b[')) return body;
  return body.endsWith('\x1b[0m') ? body : `${body}\x1b[0m`;
}

function padEnd(text, width) {
  const gap = width - visibleLength(text);
  return gap > 0 ? `${text}${' '.repeat(gap)}` : text;
}

function padStart(text, width) {
  const gap = width - visibleLength(text);
  return gap > 0 ? `${' '.repeat(gap)}${text}` : text;
}

/** Trims or pads a line so it occupies exactly `width` columns. */
function fit(text, width) {
  return padEnd(truncate(text, width), width);
}

module.exports = { stripAnsi, visibleLength, truncate, padEnd, padStart, fit };
