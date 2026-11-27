'use strict';

const assert = require('assert');
const { Session } = require('../src/attendance/session');
const { loadRoster } = require('../src/attendance/class-list');
const { WAITING_ROOM } = require('../src/attendance/groups');
const { makeTempDir, writeClassList, removeTempDir } = require('./fixtures');

module.exports = async ({ test }) => {
  const dir = makeTempDir();
  const roster = loadRoster(writeClassList(dir));
  const newSession = (threshold = 75) =>
    new Session({ label: 'T', roster, botName: 'Class Attendance', threshold });

  await test('drops the bot and merges a student on two devices', () => {
    const session = newSession();
    const snap = session.addSnap({
      entries: [
        { raw: 'Class Attendance (Me)' },
        { raw: 'C253016 , 3B' },
        { raw: 'C253016, 3B' },
        { raw: 'C253033(3B) Nusrat' },
      ],
    });
    assert.strictEqual(snap.selfDropped, 1, 'bot was not dropped');
    assert.strictEqual(snap.duplicatesMerged, 1, 'duplicate device was not merged');
    assert.strictEqual(snap.captured.length, 2);
  });

  await test('keeps waiting-room people out of the attendee list', () => {
    const session = newSession();
    const snap = session.addSnap({
      entries: [
        { raw: 'C253033 Nusrat', group: 'In the meeting' },
        { raw: 'C211064R Ishraq', group: WAITING_ROOM },
      ],
    });
    assert.strictEqual(snap.captured.length, 1);
    assert.strictEqual(snap.waiting.length, 1);
  });

  await test('works out who was absent', () => {
    const snap = newSession().addSnap({ entries: [{ raw: 'C253033 Nusrat' }] });
    assert.strictEqual(snap.absent.length, 3);
    assert.ok(snap.absent.some(student => student.id === 'C999999'));
  });

  await test('flags someone captured who is not on the roster', () => {
    const snap = newSession().addSnap({ entries: [{ raw: 'C777777 Gatecrasher' }] });
    assert.strictEqual(snap.unlisted.length, 1);
  });

  await test('an off-list student who attended reads as Present, not Unlisted', () => {
    // Retake and recourse students are not on the class list, but they were
    // in the room. Status is about attendance; Enrolment carries the rest.
    const session = newSession();
    session.addSnap({ entries: [{ raw: 'C211064R Ishraq 3DM' }, { raw: 'C253033 Nusrat' }] });
    session.addSnap({ entries: [{ raw: 'C211064R Ishraq 3DM' }, { raw: 'C253033 Nusrat' }] });

    const rows = session.summary();
    const retake = rows.find(row => row.id === 'C211064R');
    assert.strictEqual(retake.percent, 100);
    assert.strictEqual(retake.status, 'Present', 'attended every snapshot');
    assert.strictEqual(retake.inRoster, true, 'this one happens to be on the sample list');

    const offList = rows.find(row => row.id === 'C777777');
    assert.strictEqual(offList, undefined);
  });

  await test('a student absent from the list is still Absent, not Present', () => {
    const session = newSession();
    session.addSnap({ entries: [{ raw: 'C999111 Stranger CM' }] });
    const rows = session.summary();
    assert.strictEqual(rows.find(row => row.id === 'C999111').status, 'Present');
    assert.strictEqual(rows.find(row => row.id === 'C999111').inRoster, false);
    assert.strictEqual(rows.find(row => row.id === 'C999999').status, 'Absent');
    assert.ok(rows.every(row => row.status !== 'Unlisted'), 'Unlisted is no longer a status');
  });

  await test('computes presence across snapshots', () => {
    const session = newSession();
    for (let i = 0; i < 4; i += 1) {
      const entries = [{ raw: 'C253033 Nusrat' }];
      if (i === 0) entries.push({ raw: 'C253016 Rafi' });
      session.addSnap({ entries });
    }
    const rows = session.summary();
    const always = rows.find(row => row.id === 'C253033');
    const once = rows.find(row => row.id === 'C253016');
    const never = rows.find(row => row.id === 'C999999');

    assert.strictEqual(always.percent, 100);
    assert.strictEqual(always.status, 'Present');
    assert.strictEqual(once.percent, 25);
    assert.strictEqual(once.status, 'Partial');
    assert.strictEqual(never.percent, 0);
    assert.strictEqual(never.status, 'Absent');
  });

  await test('a short snapshot does not erase earlier attendance', () => {
    // Reproduces the 89 / 24 / 24 / 90 run: the short reads must not make
    // students who appeared in the full reads vanish from the summary.
    const session = newSession(50);
    const everyone = ['C253033 Nusrat', 'C253016 Rafi', 'C211064R Ishraq'];
    session.addSnap({ entries: everyone.map(raw => ({ raw })) });
    session.addSnap({ entries: [{ raw: 'C211064R Ishraq' }] });
    session.addSnap({ entries: everyone.map(raw => ({ raw })) });

    const rows = session.summary();
    assert.strictEqual(rows.find(row => row.id === 'C253033').presentCount, 2);
    assert.strictEqual(rows.find(row => row.id === 'C211064R').presentCount, 3);
    assert.strictEqual(rows.find(row => row.id === 'C253033').status, 'Present');
  });

  await test('dropping a short snapshot restores the real presence figures', () => {
    const session = newSession();
    const everyone = [{ raw: 'C253033 Nusrat' }, { raw: 'C253016 Rafi' }];
    session.addSnap({ entries: everyone });
    session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] }); // short read
    session.addSnap({ entries: everyone });
    session.addSnap({ entries: everyone });

    assert.strictEqual(session.summary().find(row => row.id === 'C253016').percent, 75);

    const removed = session.dropSnap(2);
    assert.strictEqual(removed.captured.length, 1);
    assert.deepStrictEqual(session.snaps.map(snap => snap.index), [1, 2, 3], 'not renumbered');

    const after = session.summary().find(row => row.id === 'C253016');
    assert.strictEqual(after.percent, 100);
    assert.strictEqual(after.totalSnaps, 3);
  });

  await test('dropping out-of-range or from an empty run is refused', () => {
    const session = newSession();
    assert.strictEqual(session.dropSnap(1), null);
    session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] });
    assert.strictEqual(session.dropSnap(0), null);
    assert.strictEqual(session.dropSnap(99), null);
    assert.strictEqual(session.snapCount, 1, 'a refused drop must not remove anything');
  });

  removeTempDir(dir);
};
