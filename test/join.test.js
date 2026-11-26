'use strict';

const assert = require('assert');
const { parseMeetingInput, maskJoinUrl, buildJoinUrl } = require('../src/meeting/join');

module.exports = async ({ test }) => {
  await test('reads IDs from links, spaced IDs and bare IDs', () => {
    assert.strictEqual(
      parseMeetingInput('https://us05web.zoom.us/j/12345678901?pwd=x', '').meetingId,
      '12345678901'
    );
    assert.strictEqual(parseMeetingInput('us05web.zoom.us/j/12345678901', '').meetingId, '12345678901');
    assert.strictEqual(parseMeetingInput('123 4567 8901', '').meetingId, '12345678901');
    assert.strictEqual(parseMeetingInput('123-4567-8901', '').meetingId, '12345678901');
    assert.strictEqual(parseMeetingInput('https://app.zoom.us/wc/join/12345678901', '').meetingId, '12345678901');
  });

  await test('takes the passcode out of the link', () => {
    assert.strictEqual(
      parseMeetingInput('https://us05web.zoom.us/j/12345678901?pwd=abc123', '').passcode,
      'abc123'
    );
  });

  await test('an explicit passcode is used when the link has none', () => {
    assert.strictEqual(parseMeetingInput('12345678901', 'pass99').passcode, 'pass99');
  });

  await test('never logs the passcode', () => {
    const logged = maskJoinUrl(
      parseMeetingInput('https://us05web.zoom.us/j/12345678901?pwd=topsecret', '')
    );
    assert.ok(!logged.includes('topsecret'), logged);
    assert.ok(logged.includes('pwd=***'));
  });

  await test('builds a join URL that does carry the passcode', () => {
    const url = buildJoinUrl(parseMeetingInput('12345678901', 'topsecret'));
    assert.ok(url.includes('pwd=topsecret'), url);
  });

  await test('rejects non-Zoom and unusable input', () => {
    assert.throws(() => parseMeetingInput('https://meet.google.com/abc', ''), /not a zoom\.us/);
    assert.throws(() => parseMeetingInput('hello', ''), /9-12 digit/);
    assert.throws(() => parseMeetingInput('1234', ''), /9-12 digit/);
    assert.throws(() => parseMeetingInput('', ''), /No meeting link/);
  });
};
