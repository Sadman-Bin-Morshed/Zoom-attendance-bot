#!/usr/bin/env node
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PROFILE_DIR } = require('../config/constants');

// This is the one step that needs a visible browser. Zoom and Google sign-in
// pages routinely refuse automated browsers, so the login happens in the real
// Chrome, once, and the resulting profile is reused headlessly from then on.

function candidatePaths() {
  const platform = os.platform();

  if (platform === 'win32') {
    const roots = [
      process.env['PROGRAMFILES'],
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
    ].filter(Boolean);
    return roots.map(root => path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }

  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    ];
  }

  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ];
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  for (const candidate of candidatePaths()) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    'Google Chrome was not found. Install Chrome, or set CHROME_PATH in .env to its full path.'
  );
}

async function runAuthSetup() {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  const chrome = findChrome();

  process.stdout.write(
    [
      '',
      'One-time Zoom sign-in',
      '---------------------',
      `Chrome:  ${chrome}`,
      `Profile: ${PROFILE_DIR}`,
      '',
      '1. Sign in to Zoom in the window that opens.',
      '2. Wait until the Zoom web dashboard has loaded.',
      '3. Close the window, or press Enter here, to finish.',
      '',
      'This profile holds a live Zoom session. Treat it like a password:',
      'it is excluded from git, and should never be copied or shared.',
      '',
    ].join('\n')
  );

  const child = spawn(
    chrome,
    [
      `--user-data-dir=${PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      'https://app.zoom.us/wc',
    ],
    { detached: false, stdio: 'ignore' }
  );

  child.on('error', error => {
    process.stderr.write(`Could not start Chrome: ${error.message}\n`);
    process.exit(1);
  });

  await Promise.race([
    new Promise(resolve => child.on('close', resolve)),
    new Promise(resolve => {
      process.stdin.resume();
      process.stdin.once('data', () => {
        try {
          child.kill();
        } catch (_) {
          // Already gone.
        }
        resolve();
      });
    }),
  ]);

  process.stdout.write(`\nProfile saved. The bot can now run headlessly with: npm start\n`);
  process.exit(0);
}

runAuthSetup().catch(error => {
  process.stderr.write(`Auth setup failed: ${error.message}\n`);
  process.exit(1);
});
