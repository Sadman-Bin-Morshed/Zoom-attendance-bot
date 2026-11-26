'use strict';

const fs = require('fs');
const { chromium } = require('playwright');
const { PROFILE_DIR, HEADLESS, FAKE_VIDEO_FILE } = require('../config/constants');
const log = require('../services/logger');

function buildArgs({ fakeVideoFile }) {
  const args = [
    // Grant and satisfy camera/microphone without any prompt. Without a fake
    // device the web client can stall on device enumeration when headless.
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--mute-audio',
    '--disable-notifications',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-blink-features=AutomationControlled',
  ];

  if (fakeVideoFile) {
    if (fs.existsSync(fakeVideoFile)) {
      args.push(`--use-file-for-fake-video-capture=${fakeVideoFile}`);
    } else {
      log.warn(`Fake video file not found, using Chrome's built-in test pattern: ${fakeVideoFile}`);
    }
  }

  return args;
}

/**
 * Launches Chrome with the persistent Zoom profile. Headless by default, so
 * running the bot never opens a window.
 */
async function launchBrowserEngine({
  headless = HEADLESS,
  fakeVideoFile = FAKE_VIDEO_FILE,
} = {}) {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  const options = {
    headless,
    viewport: { width: 1600, height: 1000 },
    permissions: ['microphone', 'camera'],
    ignoreDefaultArgs: ['--enable-automation'],
    args: buildArgs({ fakeVideoFile }),
  };

  log.step(`Launching Chrome (${headless ? 'headless' : 'visible window'})`);

  // Prefer the real Chrome: its headless mode carries the media codecs the Zoom
  // web client needs. 'chromium' is the full browser; the bare fallback may be
  // the headless shell, which is the least capable option.
  const attempts = [
    { label: 'installed Chrome', launch: { ...options, channel: 'chrome' } },
    { label: "Playwright's Chromium", launch: { ...options, channel: 'chromium' } },
    { label: "Playwright's default browser", launch: options },
  ];

  let context = null;
  let lastError = null;

  for (const attempt of attempts) {
    try {
      context = await chromium.launchPersistentContext(PROFILE_DIR, attempt.launch);
      break;
    } catch (error) {
      lastError = error;
      log.warn(`Could not launch ${attempt.label}: ${error.message.split('\n')[0]}`);
    }
  }

  if (!context) {
    throw new Error(
      `No usable browser could be launched. Install Google Chrome, or run "npx playwright install chromium". ` +
        `Last error: ${lastError ? lastError.message.split('\n')[0] : 'unknown'}`
    );
  }

  const page = context.pages()[0] || (await context.newPage());
  page.setDefaultTimeout(20000);

  return {
    context,
    page,
    close: async () => {
      try {
        await context.close();
      } catch (_) {
        // Already gone.
      }
    },
  };
}

module.exports = { launchBrowserEngine };
