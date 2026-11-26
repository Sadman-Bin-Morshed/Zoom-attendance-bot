'use strict';

const log = require('../services/logger');

// Reads the accessible labels of every in-meeting control, without clicking.
async function readControlLabels(ctx) {
  try {
    return await ctx.evaluate(() =>
      Array.from(document.querySelectorAll('button, [role="button"]'))
        .map(control => (control.getAttribute('aria-label') || control.textContent || '').trim())
        .filter(Boolean)
    );
  } catch (_) {
    return [];
  }
}

// Clicks an in-meeting control by its accessible label. Returns the label that
// was clicked, or null when no matching control is present.
async function clickControl(ctx, pattern) {
  try {
    return await ctx.evaluate(source => {
      const regex = new RegExp(source, 'i');
      const controls = Array.from(document.querySelectorAll('button, [role="button"]'));
      for (const control of controls) {
        const label = (control.getAttribute('aria-label') || control.textContent || '').trim();
        if (regex.test(label)) {
          control.click();
          return label;
        }
      }
      return null;
    }, pattern.source);
  } catch (_) {
    return null;
  }
}

/**
 * Turns the camera on with Chrome's fake capture device, holds it for a few
 * seconds, then turns it off again. The meeting therefore sees a normal
 * join-with-video-then-stop rather than a participant that never sends media.
 *
 * This does not hide the bot: it still appears in the participant list under
 * its display name. Use it only in meetings where the host knows the tool is
 * running.
 */
async function videoWarmup(ctx, page, seconds) {
  if (!seconds || seconds <= 0) {
    log.info('Camera warm-up skipped.');
    return false;
  }

  const started = await clickControl(ctx, /^start video$|turn on my video/);
  if (!started) {
    log.info('No "Start Video" control found; camera stays off.');
    return false;
  }

  log.info(`Camera on (fake capture device), holding for ${seconds}s.`);
  await page.waitForTimeout(seconds * 1000);

  const stopped = await clickControl(ctx, /^stop video$|turn off my video/);
  if (stopped) {
    log.ok('Camera switched back off.');
    return true;
  }

  log.warn('Could not find "Stop Video"; trying the keyboard shortcut instead.');
  try {
    await page.keyboard.press('Alt+KeyV');
  } catch (_) {
    // Nothing else to try; the camera is showing a test pattern at worst.
  }
  return false;
}

/**
 * Makes sure the microphone is muted.
 *
 * Zoom labels this control by the action it performs, not by the current state:
 * "Mute" means the mic is live, "Unmute" means it is already muted. So the
 * label is read first and the control is only clicked when it says "Mute".
 */
async function ensureMuted(ctx) {
  const labels = await readControlLabels(ctx);
  const alreadyMuted = labels.some(label => /^unmute\b/i.test(label));

  if (alreadyMuted) {
    log.info('Microphone already muted.');
    return true;
  }

  const clicked = await clickControl(ctx, /^mute\b/);
  if (clicked) {
    log.info('Microphone muted.');
    return true;
  }

  log.info('No microphone control found; audio was never joined.');
  return false;
}

module.exports = { videoWarmup, ensureMuted, clickControl, readControlLabels };
