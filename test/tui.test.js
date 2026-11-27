'use strict';

const assert = require('assert');
const { PassThrough, Writable } = require('stream');

const { visibleLength, truncate, fit, stripAnsi } = require('../src/tui/text');
const { createTheme } = require('../src/tui/theme');
const { buildFrame, elapsedOf } = require('../src/tui/layout');
const { sectionRows, retakeCount, snapshotCounts } = require('../src/tui/state');
const { Screen } = require('../src/tui/screen');
const { TuiApp } = require('../src/tui/app');
const { handleCommand } = require('../src/cli/commands');
const { Session } = require('../src/attendance/session');
const { loadRoster } = require('../src/attendance/class-list');
const log = require('../src/util/log');
const { makeTempDir, writeClassList, removeTempDir } = require('./fixtures');

const tick = () => new Promise(resolve => setImmediate(resolve));
// readline waits out its escape-sequence timeout before reporting a lone Esc.
const afterEscapeTimeout = () => new Promise(resolve => setTimeout(resolve, 600));

function fakeOutput({ columns = 80, rows = 24 } = {}) {
  const chunks = [];
  const stream = new Writable({
    write(chunk, encoding, done) {
      chunks.push(String(chunk));
      done();
    },
  });
  stream.isTTY = true;
  stream.columns = columns;
  stream.rows = rows;
  stream.written = () => chunks.join('');
  return stream;
}

function fakeInput() {
  const stream = new PassThrough();
  stream.isTTY = true;
  stream.setRawMode = function setRawMode(value) {
    this.rawMode = value;
    return this;
  };
  return stream;
}

module.exports = async ({ test }) => {
  const colour = createTheme({ color: true, unicode: true });
  const plain = createTheme({ color: false, unicode: false });

  await test('width is measured in visible characters, not bytes', () => {
    const painted = `${colour.accent('hello')} world`;
    assert.strictEqual(visibleLength(painted), 11);
    assert.strictEqual(stripAnsi(painted), 'hello world');
  });

  await test('truncating never cuts through a colour escape', () => {
    const painted = `${colour.accent('hello')} world`;
    const cut = truncate(painted, 8);
    assert.strictEqual(visibleLength(cut), 8);
    assert.ok(cut.endsWith('\x1b[0m'), 'colour must be closed off');
  });

  await test('fit pads and trims to an exact column count', () => {
    assert.strictEqual(visibleLength(fit(colour.ok('ab'), 10)), 10);
    assert.strictEqual(visibleLength(fit('a'.repeat(40), 10)), 10);
  });

  await test('NO_COLOR and a dumb terminal drop the escapes', () => {
    assert.strictEqual(createTheme({ env: { NO_COLOR: '1' } }).accent('x'), 'x');
    assert.strictEqual(createTheme({ env: { TERM: 'dumb' } }).ok('x'), 'x');
  });

  await test('a non-UTF-8 locale falls back to ASCII box drawing', () => {
    const ascii = createTheme({ env: { LANG: 'C' }, unicode: null });
    if (process.platform !== 'win32') {
      assert.strictEqual(ascii.glyphs.vertical, '|');
    }
    assert.strictEqual(createTheme({ unicode: true }).glyphs.vertical, '│');
  });

  const baseState = overrides => ({
    theme: plain,
    width: 80,
    height: 24,
    label: 'CSE-3101',
    botName: 'Class Attendance',
    phase: 'in-meeting',
    startedAt: new Date(Date.now() - 65000),
    now: new Date(),
    sections: [
      { name: 'CM', present: 12, absent: 33 },
      { name: 'DM', present: 17, absent: 29 },
    ],
    retake: 6,
    snaps: [31, 30],
    workbook: 'exports/book.xlsx',
    log: [],
    mode: 'normal',
    keys: [{ key: 's', label: 'snap' }, { key: 'q', label: 'quit' }],
    ...overrides,
  });

  await test('a frame is exactly as tall and wide as the terminal', () => {
    for (const [width, height] of [[80, 24], [120, 40], [60, 16], [200, 60]]) {
      const frame = buildFrame(baseState({ width, height }));
      assert.strictEqual(frame.length, height, `height at ${width}x${height}`);
      for (const line of frame) {
        assert.ok(visibleLength(line) <= width, `line too wide at ${width}: ${visibleLength(line)}`);
      }
    }
  });

  await test('a tiny terminal still produces a usable frame', () => {
    const frame = buildFrame(baseState({ width: 20, height: 12 }));
    assert.strictEqual(frame.length, 12);
    assert.ok(frame.join('\n').includes('CM'));
  });

  await test('the frame shows the numbers that matter', () => {
    const text = buildFrame(baseState()).join('\n');
    assert.ok(text.includes('CSE-3101'), 'label');
    assert.ok(text.includes('In the meeting'), 'phase');
    assert.ok(text.includes('12') && text.includes('33'), 'section counts');
    assert.ok(text.includes('retake/recourse'), 'retake count');
    assert.ok(text.includes('31, 30'), 'snapshot counts');
  });

  await test('a group with nobody on the class list shows no attendance rate', () => {
    const text = buildFrame(
      baseState({ sections: [{ name: '', present: 2, absent: null }] })
    ).join('\n');
    assert.ok(text.includes('unassigned'));
    assert.ok(text.includes('not on the class list'));
    assert.ok(!text.includes('100%'), 'an unassigned group must not read as 100% present');
  });

  await test('prompt mode replaces the key hints with an input line', () => {
    const text = buildFrame(
      baseState({ mode: 'prompt', promptLabel: 'label', promptValue: 'CSE-31' })
    ).join('\n');
    assert.ok(text.includes('CSE-31'));
    assert.ok(text.includes('esc to cancel'));
    assert.ok(!text.includes('q quit'), 'key hints should be hidden while typing');
  });

  await test('elapsed time rolls over into hours', () => {
    const from = new Date(0);
    assert.strictEqual(elapsedOf(from, new Date(65000)), '01:05');
    assert.strictEqual(elapsedOf(from, new Date(3725000)), '1:02:05');
  });

  await test('the screen only rewrites lines that changed', () => {
    const output = fakeOutput();
    const screen = new Screen(output);
    screen.start();
    screen.render(['one', 'two', 'three']);
    const before = output.written().length;
    screen.render(['one', 'CHANGED', 'three']);
    const delta = output.written().slice(before);
    assert.ok(delta.includes('CHANGED'));
    assert.ok(!delta.includes('three'), 'unchanged lines should not be repainted');
    screen.stop();
  });

  await test('the screen restores the terminal on stop, and stop is idempotent', () => {
    const output = fakeOutput();
    const screen = new Screen(output);
    screen.start();
    assert.ok(output.written().includes('\x1b[?1049h'), 'alternate buffer not entered');
    assert.ok(output.written().includes('\x1b[?25l'), 'cursor not hidden');
    screen.stop();
    screen.stop();
    const text = output.written();
    assert.ok(text.includes('\x1b[?1049l'), 'alternate buffer not left');
    assert.ok(text.includes('\x1b[?25h'), 'cursor not restored');
    assert.strictEqual(text.split('\x1b[?1049l').length - 1, 1, 'restored more than once');
  });

  // --- the app, driven by real keypresses over fake streams ---

  const dir = makeTempDir();
  const roster = loadRoster(writeClassList(dir));

  function makeApp() {
    const session = new Session({
      label: 'T',
      roster,
      botName: 'Class Attendance',
      threshold: 75,
      sections: 'AM,BM,CM,DM',
    });
    session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }, { raw: 'C253016 Rafi' }] });

    const calls = { snap: 0, save: 0, shutdown: 0 };
    const context = {
      session,
      roster,
      outputPath: '/tmp/book.xlsx',
      async queueSnap() {
        calls.snap += 1;
        session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] });
      },
      async saveWorkbook() {
        calls.save += 1;
        return { filePath: '/tmp/book.xlsx', rows: session.summary() };
      },
      async shutdown() {
        calls.shutdown += 1;
      },
    };

    const input = fakeInput();
    const output = fakeOutput();
    const app = new TuiApp({
      session,
      botName: 'Class Attendance',
      outputPath: '/tmp/book.xlsx',
      handleCommand,
      context,
      input,
      output,
      theme: plain,
    });
    return { app, input, output, calls, session, context };
  }

  await test('s takes a snapshot and q leaves', async () => {
    const { app, input, calls } = makeApp();
    app.start();
    input.write('s');
    await tick();
    assert.strictEqual(calls.snap, 1, 's did not snap');
    input.write('q');
    await tick();
    assert.strictEqual(calls.shutdown, 1, 'q did not shut down');
    app.stop();
  });

  await test('an unbound key does nothing', async () => {
    const { app, input, calls } = makeApp();
    app.start();
    input.write('z');
    await tick();
    assert.strictEqual(calls.snap, 0);
    assert.strictEqual(calls.shutdown, 0);
    app.stop();
  });

  await test('l opens a prompt, and escape cancels it', async () => {
    const { app, input, session } = makeApp();
    app.start();
    input.write('l');
    await tick();
    assert.strictEqual(app.mode, 'prompt');
    input.write('a');
    input.write('b');
    await tick();
    assert.strictEqual(app.promptValue, 'ab');
    input.write('\x1b');
    await afterEscapeTimeout();
    assert.strictEqual(app.mode, 'normal');
    assert.strictEqual(session.label, 'T', 'cancelling must not change the label');
    app.stop();
  });

  await test('typing a label and pressing enter applies it', async () => {
    const { app, input, session } = makeApp();
    app.start();
    input.write('l');
    await tick();
    for (const character of 'CSE-3101') input.write(character);
    await tick();
    input.write('\r');
    await tick();
    assert.strictEqual(app.mode, 'normal');
    assert.strictEqual(session.label, 'CSE-3101');
    app.stop();
  });

  await test('while a prompt is open, keys are not commands', async () => {
    const { app, input, calls } = makeApp();
    app.start();
    input.write('l');
    await tick();
    input.write('s');
    await tick();
    assert.strictEqual(calls.snap, 0, 's should have been typed, not run');
    assert.strictEqual(app.promptValue, 's');
    app.stop();
  });

  await test('log output is captured into the activity pane, not printed', async () => {
    const { app, output } = makeApp();
    app.start();
    log.ok('a thing happened');
    await tick();
    assert.ok(
      app.logLines.some(entry => entry.text === 'a thing happened'),
      'log line did not reach the pane'
    );
    assert.ok(output.written().includes('a thing happened'), 'should be drawn in the frame');
    app.stop();
    // The sink must be released, or later plain output would vanish.
    assert.strictEqual(app.stopped, true);
  });

  await test('stopping restores raw mode and the cursor', async () => {
    const { app, input, output } = makeApp();
    app.start();
    assert.strictEqual(input.rawMode, true);
    app.stop();
    assert.strictEqual(input.rawMode, false);
    assert.ok(output.written().includes('\x1b[?25h'));
    assert.strictEqual(input.listenerCount('keypress'), 0, 'listener leaked');
  });

  await test('a command that throws is reported, not fatal', async () => {
    const { app, input, context } = makeApp();
    context.queueSnap = async () => {
      throw new Error('scrape exploded');
    };
    app.start();
    input.write('s');
    await tick();
    await tick();
    assert.strictEqual(app.stopped, false, 'the dashboard should survive a failed command');
    app.stop();
  });

  // Nothing above may leave the logger redirected.
  await test('the logger is back to normal after the dashboard stops', () => {
    let printed = '';
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = chunk => {
      printed += chunk;
      return true;
    };
    log.ok('back to stdout');
    process.stdout.write = original;
    assert.ok(printed.includes('back to stdout'));
  });

  removeTempDir(dir);
};
