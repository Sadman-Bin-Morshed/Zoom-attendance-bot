'use strict';

const assert = require('assert');
const { parseParticipant, isSelf, idKeyOf } = require('../src/attendance/display-name');
const { REAL_DISPLAY_NAMES } = require('./fixtures');

module.exports = async ({ test }) => {
  for (const [raw, expected] of Object.entries(REAL_DISPLAY_NAMES)) {
    await test(`parses ${JSON.stringify(raw)}`, () => {
      const parsed = parseParticipant(raw);
      assert.strictEqual(parsed.id, expected.id, `id was ${parsed.id}`);
      if (expected.section !== undefined) {
        assert.strictEqual(parsed.section, expected.section, `section was ${parsed.section}`);
      }
      if (expected.name !== undefined) {
        assert.strictEqual(parsed.name, expected.name, `name was ${parsed.name}`);
      }
    });
  }

  await test('keeps the letter prefix that the old regex dropped', () => {
    assert.strictEqual(parseParticipant('C-253033(3B)').id, 'C253033');
  });

  await test('keeps the trailing letter that the old regex dropped', () => {
    assert.strictEqual(parseParticipant('C211064R').id, 'C211064R');
  });

  await test('never leaves the section inside the name', () => {
    for (const raw of Object.keys(REAL_DISPLAY_NAMES)) {
      const { name } = parseParticipant(raw);
      assert.ok(!/\b[1-9][A-Z]\b/.test(name), `section leaked into name: ${name}`);
    }
  });

  await test('spacing variants of one ID share a key', () => {
    assert.strictEqual(
      parseParticipant('C253016 , 3B').idKey,
      parseParticipant('C253016, 3B').idKey
    );
  });

  await test('an ID with and without its letter prefix share a key', () => {
    assert.strictEqual(idKeyOf('C253152'), idKeyOf('253152'));
  });

  await test('identifies the bot itself', () => {
    assert.ok(isSelf('Class Attendance (Me)', 'Class Attendance'));
    assert.ok(isSelf('Class Attendance', 'Class Attendance'));
    assert.ok(isSelf('Someone Else (Me)', 'Class Attendance'));
    assert.ok(!isSelf('C231045 - Sadman', 'Class Attendance'));
  });

  await test('handles empty and malformed input', () => {
    assert.strictEqual(parseParticipant('').id, '');
    assert.strictEqual(parseParticipant(null).name, '');
    assert.strictEqual(parseParticipant(undefined).raw, '');
  });
};
