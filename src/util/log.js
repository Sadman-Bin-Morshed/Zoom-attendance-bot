'use strict';

const { localClockTime } = require('./local-time');

let quiet = false;

function setQuiet(value) {
  quiet = Boolean(value);
}

function write(stream, prefix, message) {
  if (quiet && stream === process.stdout) return;
  stream.write(`[${localClockTime()}] ${prefix} ${message}\n`);
}

module.exports = {
  setQuiet,
  step: msg => write(process.stdout, '>', msg),
  info: msg => write(process.stdout, ' ', msg),
  ok: msg => write(process.stdout, 'OK', msg),
  warn: msg => write(process.stdout, 'WARN', msg),
  error: msg => write(process.stderr, 'ERROR', msg),
  plain: msg => process.stdout.write(`${msg}\n`),
};
