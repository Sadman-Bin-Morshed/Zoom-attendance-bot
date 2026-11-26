'use strict';

// Only selectors that are actually used live here. Zoom changes its web client
// markup regularly, so every selector is a comma-separated list of the forms
// seen in the wild, and the scraper always has a structural fallback.

const PARTICIPANT_NAME_ROWS = [
  '.participants-item__display-name',
  '.participants-item-name',
  '[class*="participants-item__display-name"]',
  '.participants-li [class*="display-name"]',
  '#participants-ul li span[class*="name"]',
].join(', ');

module.exports = {
  WEBCLIENT_IFRAME: 'iframe#webclient, iframe.webclient-iframe, iframe[src*="/wc/"]',

  NAME_INPUT: [
    'input#input-for-name',
    'input#inputname',
    'input[name="user_name"]',
    'input[placeholder*="name" i]',
  ].join(', '),

  JOIN_BUTTON: [
    'button.zm-btn.preview-join-button',
    'button.preview-join-button',
    'button[type="submit"]',
  ].join(', '),

  CONSENT_BUTTON: 'button#wc_agree1',

  PARTICIPANT_NAME_ROWS,

  PARTICIPANTS_PANEL: [
    '.participants-panel',
    '.participants-container',
    '.participants-section-container',
    '#participants-ul',
    '.participants-ul',
  ].join(', '),

  LIST_SCROLLERS: [
    '.ReactVirtualized__Grid',
    '#participants-ul',
    '.participants-ul',
    '.participants-section-container',
    '.participants-panel',
  ],

  // Containers that a dismissable popup may live inside. Buttons are only
  // clicked when they sit inside one of these, never anywhere on the page.
  DIALOG_CONTAINERS: [
    '[role="dialog"]',
    '[role="alertdialog"]',
    '.zm-modal',
    '.zm-dialog',
    '.join-dialog',
  ].join(', '),
};
