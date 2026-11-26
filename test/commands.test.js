'use strict';

const assert = require('assert');
const { handleCommand, COMMANDS, COMMAND_HINT } = require('../src/cli/commands');
const { Session } = require('../src/attendance/session');
const { loadRoster } = require('../src/attendance/class-list');
const log = require('../src/util/log');
const { makeTempDir, writeClassList, removeTempDir } = require('./fixtures');
const { captureOutput } = require('./harness');

module.exports = async ({ test }) => {
  const dir = makeTempDir();
  const roster = loadRoster(writeClassList(dir));
  log.setQuiet(true);

  // A context with the side-effecting parts faked, so commands can be run
  // without a browser or a meeting.
  function makeContext({ snapshots = 0 } = {}) {
    const session = new Session({ label: 'T', roster, botName: 'Class Attendance', threshold: 75 });
    for (let i = 0; i < snapshots; i += 1) {
      session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }, { raw: 'C253016 Rafi' }] });
    }
    const calls = { queueSnap: 0, saveWorkbook: 0, shutdown: 0 };
    return {
      session,
      roster,
      outputPath: '/tmp/book.xlsx',
      calls,
      async queueSnap(options) {
        calls.queueSnap += 1;
        calls.lastQueueSnapOptions = options;
        session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] });
      },
      async saveWorkbook() {
        calls.saveWorkbook += 1;
        return { filePath: '/tmp/book.xlsx', rows: session.summary() };
      },
      async shutdown(reason, options) {
        calls.shutdown += 1;
        calls.shutdownOptions = options;
      },
    };
  }

  await test('snap takes a snapshot, and its aliases do the same', async () => {
    for (const word of ['snap', 'take', 'attendance']) {
      const context = makeContext();
      const result = await handleCommand(word, context);
      assert.strictEqual(result.ran, true, `${word} did not run`);
      assert.strictEqual(context.calls.queueSnap, 1);
    }
  });

  await test('count does not leave a snapshot behind', async () => {
    const context = makeContext({ snapshots: 1 });
    await handleCommand('count', context);
    assert.strictEqual(context.calls.lastQueueSnapOptions.save, false, 'count must not save');
    assert.strictEqual(context.session.snapCount, 1, 'the headcount was kept in the grid');
    assert.strictEqual(context.calls.saveWorkbook, 0);
  });

  await test('drop removes the last snapshot and resaves', async () => {
    const context = makeContext({ snapshots: 3 });
    await handleCommand('drop', context);
    assert.strictEqual(context.session.snapCount, 2);
    assert.strictEqual(context.calls.saveWorkbook, 1);
  });

  await test('drop n removes that snapshot and renumbers', async () => {
    const context = makeContext({ snapshots: 3 });
    await handleCommand('drop 1', context);
    assert.strictEqual(context.session.snapCount, 2);
    assert.deepStrictEqual(context.session.snaps.map(snap => snap.index), [1, 2]);
  });

  await test('drop refuses a bad number and changes nothing', async () => {
    const context = makeContext({ snapshots: 2 });
    for (const input of ['drop 0', 'drop 99', 'drop abc']) {
      await handleCommand(input, context);
    }
    assert.strictEqual(context.session.snapCount, 2);
    assert.strictEqual(context.calls.saveWorkbook, 0);
  });

  await test('drop on an empty run is refused', async () => {
    const context = makeContext();
    await handleCommand('drop', context);
    assert.strictEqual(context.calls.saveWorkbook, 0);
  });

  await test('label changes the class label, and refuses an empty one', async () => {
    const context = makeContext();
    await handleCommand('label CSE-3101', context);
    assert.strictEqual(context.session.label, 'CSE-3101');
    await handleCommand('label', context);
    assert.strictEqual(context.session.label, 'CSE-3101', 'an empty label should be refused');
  });

  await test('label keeps multi-word names intact', async () => {
    const context = makeContext();
    await handleCommand('label Software Engineering Lab', context);
    assert.strictEqual(context.session.label, 'Software Engineering Lab');
  });

  await test('status prints the run without touching it', async () => {
    const context = makeContext({ snapshots: 2 });
    const { output } = await captureOutput(() => handleCommand('status', context));
    assert.ok(output.includes('Snapshots'), output);
    assert.ok(output.includes('/tmp/book.xlsx'), output);
    assert.strictEqual(context.session.snapCount, 2);
  });

  await test('exit asks for shutdown without a final snapshot', async () => {
    const context = makeContext({ snapshots: 1 });
    for (const word of ['exit', 'quit', 'leave']) {
      const fresh = makeContext({ snapshots: 1 });
      await handleCommand(word, fresh);
      assert.strictEqual(fresh.calls.shutdown, 1, `${word} did not shut down`);
      assert.strictEqual(fresh.calls.shutdownOptions.finalSnap, false);
    }
    assert.strictEqual(context.calls.shutdown, 0);
  });

  await test('empty input is ignored', async () => {
    const context = makeContext();
    for (const input of ['', '   ', null, undefined]) {
      const result = await handleCommand(input, context);
      assert.strictEqual(result.ran, false);
    }
    assert.strictEqual(context.calls.queueSnap, 0);
  });

  await test('an unknown command is reported, not thrown', async () => {
    const context = makeContext();
    const result = await handleCommand('frobnicate', context);
    assert.strictEqual(result.ran, false);
    assert.strictEqual(context.calls.queueSnap, 0);
  });

  await test('commands are case-insensitive', async () => {
    const context = makeContext();
    await handleCommand('SNAP', context);
    assert.strictEqual(context.calls.queueSnap, 1);
  });

  await test('a failing command is caught so the run continues', async () => {
    const context = makeContext();
    context.queueSnap = async () => {
      throw new Error('scrape exploded');
    };
    const result = await handleCommand('snap', context);
    assert.strictEqual(result.ran, false, 'the failure should be reported, not thrown');
  });

  await test('the prompt hint lists every command', () => {
    for (const name of Object.keys(COMMANDS)) {
      assert.ok(COMMAND_HINT.includes(name), `${name} is missing from the prompt hint`);
    }
  });

  log.setQuiet(false);
  removeTempDir(dir);
};
