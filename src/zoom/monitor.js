'use strict';

const { getZoomContext } = require('../browser/zoomContext');

const ENDED_PATTERNS = [
  /this meeting has been ended/i,
  /the meeting has ended/i,
  /meeting has been ended by host/i,
  /you have been removed/i,
  /the host has removed you/i,
  /removed from the meeting/i,
  /you left the meeting/i,
  /host ended this meeting/i,
];

/**
 * Polls for the meeting ending or the bot being removed, so a run can save a
 * final snapshot and shut down instead of sitting on a dead page. Previously
 * the only way out was Ctrl+C, which left Chrome running.
 */
function startMeetingMonitor(page, { intervalMs = 5000, onEnded } = {}) {
  let stopped = false;
  let fired = false;

  const timer = setInterval(async () => {
    if (stopped || fired) return;

    let reason = null;
    try {
      if (page.isClosed()) {
        reason = 'The browser page was closed.';
      } else {
        const ctx = await getZoomContext(page);
        const text = await ctx.evaluate(
          () => ((document.body && document.body.innerText) || '').slice(0, 4000)
        );
        const matched = ENDED_PATTERNS.find(pattern => pattern.test(text));
        if (matched) reason = 'Zoom reported that the meeting ended or the bot was removed.';
      }
    } catch (error) {
      if (/closed|detached|crashed|Target page/i.test(error.message)) {
        reason = 'Lost the connection to the meeting page.';
      }
    }

    if (reason) {
      fired = true;
      clearInterval(timer);
      if (typeof onEnded === 'function') onEnded(reason);
    }
  }, intervalMs);

  timer.unref?.();

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

module.exports = { startMeetingMonitor };
