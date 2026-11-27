'use strict';

// Colours and box-drawing characters, with plain fallbacks. Honours NO_COLOR
// (https://no-color.org) and drops to ASCII when the terminal is not using a
// UTF-8 locale, so the dashboard stays readable over a basic SSH session.

const UNICODE_GLYPHS = {
  topLeft: '╭',
  topRight: '╮',
  bottomLeft: '╰',
  bottomRight: '╯',
  horizontal: '─',
  vertical: '│',
  dot: '●',
  barFull: '█',
  barEmpty: '░',
  tick: '✓',
  arrow: '›',
};

const ASCII_GLYPHS = {
  topLeft: '+',
  topRight: '+',
  bottomLeft: '+',
  bottomRight: '+',
  horizontal: '-',
  vertical: '|',
  dot: '*',
  barFull: '#',
  barEmpty: '.',
  tick: 'y',
  arrow: '>',
};

const CODES = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  accent: '\x1b[38;5;75m',
  ok: '\x1b[38;5;78m',
  warn: '\x1b[38;5;214m',
  danger: '\x1b[38;5;203m',
  muted: '\x1b[38;5;245m',
  invert: '\x1b[7m',
};

function supportsUnicode(env) {
  const locale = `${env.LC_ALL || ''}${env.LC_CTYPE || ''}${env.LANG || ''}`;
  if (env.WT_SESSION || env.TERM_PROGRAM) return true;
  if (process.platform === 'win32') return true;
  return /UTF-?8/i.test(locale);
}

function createTheme({ env = process.env, color = true, unicode = null } = {}) {
  const useColor = color && !env.NO_COLOR && env.TERM !== 'dumb';
  const useUnicode = unicode === null ? supportsUnicode(env) : unicode;

  const paint = code => text => (useColor ? `${code}${text}${CODES.reset}` : String(text));

  return {
    useColor,
    useUnicode,
    glyphs: useUnicode ? UNICODE_GLYPHS : ASCII_GLYPHS,
    bold: paint(CODES.bold),
    dim: paint(CODES.dim),
    accent: paint(CODES.accent),
    ok: paint(CODES.ok),
    warn: paint(CODES.warn),
    danger: paint(CODES.danger),
    muted: paint(CODES.muted),
    invert: paint(CODES.invert),
    plain: text => String(text),
  };
}

module.exports = { createTheme, UNICODE_GLYPHS, ASCII_GLYPHS, CODES };
