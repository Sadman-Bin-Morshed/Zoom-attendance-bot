'use strict';

const assert = require('assert');
const { parseArgs, USAGE } = require('../src/cli/options');

module.exports = async ({ test }) => {
  await test('sensible defaults with no arguments', () => {
    const options = parseArgs([]);
    assert.strictEqual(options.meeting, null);
    assert.strictEqual(options.label, 'Class');
    assert.strictEqual(options.interval, 0);
    assert.strictEqual(options.once, false);
    assert.strictEqual(options.headful, false);
    assert.strictEqual(options.threshold, null, 'null means "fall back to settings"');
    assert.strictEqual(options.videoWarmup, null);
  });

  await test('reads every value option', () => {
    const options = parseArgs([
      '--meeting', '12345678901',
      '--passcode', 'abc',
      '--label', 'CSE-3101',
      '--roster', 'my.csv',
      '--interval', '10',
      '--out', 'somewhere',
      '--name', 'Attendance Bot',
      '--threshold', '80',
      '--video-warmup', '6',
      '--fake-video', 'clip.y4m',
    ]);
    assert.strictEqual(options.meeting, '12345678901');
    assert.strictEqual(options.passcode, 'abc');
    assert.strictEqual(options.label, 'CSE-3101');
    assert.strictEqual(options.roster, 'my.csv');
    assert.strictEqual(options.interval, 10);
    assert.strictEqual(options.out, 'somewhere');
    assert.strictEqual(options.name, 'Attendance Bot');
    assert.strictEqual(options.threshold, 80);
    assert.strictEqual(options.videoWarmup, 6);
    assert.strictEqual(options.fakeVideo, 'clip.y4m');
  });

  await test('reads every flag', () => {
    const options = parseArgs(['--once', '--headful', '--csv', '--quiet', '--no-video-warmup']);
    assert.strictEqual(options.once, true);
    assert.strictEqual(options.headful, true);
    assert.strictEqual(options.csv, true);
    assert.strictEqual(options.quiet, true);
    assert.strictEqual(options.videoWarmup, 0, '--no-video-warmup means zero seconds');
  });

  await test('a bare argument is taken as the meeting', () => {
    assert.strictEqual(parseArgs(['12345678901']).meeting, '12345678901');
  });

  await test('--help is recognised on its own and alongside others', () => {
    assert.strictEqual(parseArgs(['--help']).help, true);
    assert.strictEqual(parseArgs(['-h']).help, true);
    assert.strictEqual(parseArgs(['--meeting', '1', '--help']).help, true);
  });

  await test('a non-numeric number is rejected rather than silently ignored', () => {
    // Number('abc') is NaN, which is falsy, so this used to slip through
    // validation and then do nothing at all.
    assert.throws(() => parseArgs(['--interval', 'abc']), /needs a number/);
    assert.throws(() => parseArgs(['--threshold', 'high']), /needs a number/);
    assert.throws(() => parseArgs(['--video-warmup', 'x']), /needs a number/);
  });

  await test('out-of-range numbers are rejected', () => {
    assert.throws(() => parseArgs(['--threshold', '150']), /between 0 and 100/);
    assert.throws(() => parseArgs(['--threshold', '-1']), /between 0 and 100/);
    assert.throws(() => parseArgs(['--interval', '-5']), /positive number/);
    assert.throws(() => parseArgs(['--video-warmup', '-2']), /0 or more/);
  });

  await test('a missing value is rejected', () => {
    assert.throws(() => parseArgs(['--meeting']), /needs a value/);
    assert.throws(() => parseArgs(['--label', '--csv']), /needs a value/);
  });

  await test('an unknown option is rejected', () => {
    assert.throws(() => parseArgs(['--bogus']), /Unknown option/);
  });

  await test('the usage text documents every option that is parsed', () => {
    const documented = USAGE.match(/--[a-z-]+/g) || [];
    for (const flag of ['--meeting', '--passcode', '--label', '--roster', '--interval',
      '--once', '--out', '--name', '--threshold', '--video-warmup', '--no-video-warmup',
      '--fake-video', '--headful', '--csv', '--quiet', '--help']) {
      assert.ok(documented.includes(flag), `${flag} is missing from the usage text`);
    }
  });
};
