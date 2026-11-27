'use strict';

const { localClockTime } = require('./local-time');

let quiet = false;
let sink = null;

function setQuiet(value) {
  quiet = Boolean(value);
}

/**
 * Redirects output somewhere else, used by the TUI so log lines appear in its
 * activity pane instead of being printed over the dashboard. Pass null to go
 * back to printing.
 */
function setSink(fn) {
  sink = typeof fn === 'function' ? fn : null;
}

function write(stream, prefix, message, level) {
  if (sink) {
    sink({ level, text: String(message), time: localClockTime() });
    return;
  }
  if (quiet && stream === process.stdout) return;
  stream.write(`[${localClockTime()}] ${prefix} ${message}\n`);
}

module.exports = {
  setQuiet,
  setSink,
  step: msg => write(process.stdout, '>', msg, 'info'),
  info: msg => write(process.stdout, ' ', msg, 'info'),
  ok: msg => write(process.stdout, 'OK', msg, 'ok'),
  warn: msg => write(process.stdout, 'WARN', msg, 'warn'),
  error: msg => write(process.stderr, 'ERROR', msg, 'error'),
  plain: msg => {
    if (sink) {
      sink({ level: 'info', text: String(msg).trim(), time: localClockTime() });
      return;
    }
    process.stdout.write(`${msg}\n`);
  },
};
