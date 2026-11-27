'use strict';

const path = require('path');

const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });

function asBool(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

function asInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function resolveFromRoot(value, fallback) {
  return path.resolve(ROOT, String(value || fallback));
}

module.exports = {
  ROOT,

  // Identity shown to everyone else in the meeting.
  BOT_NAME: process.env.BOT_NAME || 'Class Attendance',

  // Headless is the default: the bot is a CLI tool, no window should appear.
  HEADLESS: asBool(process.env.HEADLESS, true),

  PROFILE_DIR: resolveFromRoot(process.env.PROFILE_DIR, 'auth/chrome_profile'),
  EXPORTS_DIR: resolveFromRoot(process.env.EXPORTS_DIR, 'exports'),
  ROSTER_PATH: resolveFromRoot(process.env.ROSTER_PATH, 'data/students.csv'),

  // Optional .y4m / .mjpeg clip fed to Chrome's fake camera device.
  FAKE_VIDEO_FILE: process.env.FAKE_VIDEO_FILE
    ? resolveFromRoot(process.env.FAKE_VIDEO_FILE, '')
    : null,

  // Seconds the camera stays on after joining before it is switched off again.
  VIDEO_WARMUP_SECONDS: asInt(process.env.VIDEO_WARMUP_SECONDS, 4),

  // Section names used at your institution, e.g. 3AM,3BM,3CM,3DM. Leaving this
  // blank still detects a digit followed by one or two letters, but naming them
  // lets a bare "CM" be resolved to "3CM" and flags typos such as "2DM".
  SECTIONS: process.env.SECTIONS || '',

  // Participants that are never students: platform or host accounts such as
  // "BdREN vSession host". Comma separated, matched on the whole name.
  IGNORE_NAMES: process.env.IGNORE_NAMES || '',

  // Percentage of snapshots a student must appear in to count as present.
  PRESENCE_THRESHOLD: asInt(process.env.PRESENCE_THRESHOLD, 75),

  // How long to wait to get past the waiting room, in milliseconds.
  JOIN_TIMEOUT_MS: asInt(process.env.JOIN_TIMEOUT_MS, 180000),

  // Warn when a snapshot captures less than this share of the previous one.
  SNAP_DROP_WARNING_RATIO: 0.6,
};
