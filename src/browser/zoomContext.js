'use strict';

const { WEBCLIENT_IFRAME } = require('../config/selectors');

/**
 * The Zoom web client sometimes renders inside an iframe and sometimes directly
 * in the page. Every module needs this, so it lives here once instead of being
 * duplicated in navigator.js and scraper.js.
 */
async function getZoomContext(page) {
  try {
    const element = await page.$(WEBCLIENT_IFRAME);
    if (element) {
      const frame = await element.contentFrame();
      if (frame) return frame;
    }
  } catch (_) {
    // Frame detached mid-call; fall through to the page itself.
  }
  return page;
}

module.exports = { getZoomContext };
