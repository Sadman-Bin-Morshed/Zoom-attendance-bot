'use strict';

// All timestamps are machine-local. The previous version used toISOString(),
// which is UTC, so a 21:22 class in Dhaka was filed as 15:22.

function pad(n) {
  return String(n).padStart(2, '0');
}

function offsetSuffix(date) {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

function localDateOnly(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localClockTime(date = new Date()) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// Safe for filenames on Windows, macOS and Linux.
function localFileStamp(date = new Date()) {
  return `${localDateOnly(date)}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function localTimestamp(date = new Date()) {
  return `${localDateOnly(date)} ${localClockTime(date)} (UTC${offsetSuffix(date)})`;
}

module.exports = {
  localDateOnly,
  localClockTime,
  localFileStamp,
  localTimestamp,
  offsetSuffix,
};
