'use strict';

// Plain node test runner: no dev dependencies, run with `npm test`.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseParticipant, isSelf, idKeyOf } = require('../src/services/parser');
const { loadRoster, matchStudent, parseCsv } = require('../src/services/roster');
const { Session, WAITING_ROOM } = require('../src/services/session');
const { writeSessionWorkbook, writeSummaryCsv } = require('../src/services/workbook');
const { parseMeetingInput, maskJoinUrl } = require('../src/zoom/navigator');
const { localFileStamp } = require('../src/services/clock');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result.then(
        () => {
          passed += 1;
          process.stdout.write(`  pass  ${name}\n`);
        },
        error => {
          failed += 1;
          process.stdout.write(`  FAIL  ${name}\n        ${error.message}\n`);
        }
      );
    }
    passed += 1;
    process.stdout.write(`  pass  ${name}\n`);
  } catch (error) {
    failed += 1;
    process.stdout.write(`  FAIL  ${name}\n        ${error.message}\n`);
  }
  return Promise.resolve();
}

// Display names taken verbatim from this project's own earlier exports.
const REAL_DISPLAY_NAMES = {
  'C-253033(3B)': { id: 'C253033', section: '3B' },
  'Ishraq_3D_C211064R': { id: 'C211064R', section: '3D', name: 'Ishraq' },
  '3D  C221151R': { id: 'C221151R', section: '3D' },
  C223193R: { id: 'C223193R', section: '' },
  'Jahid_253152_3D': { id: '253152', section: '3D', name: 'Jahid' },
  '3B_C221170_Fahim Islam Ch': { id: 'C221170', section: '3B', name: 'Fahim Islam Ch' },
  'C231128 (3B)': { id: 'C231128', section: '3B' },
  'C241215_3D_Sami Jahan Bin Ahmed': { id: 'C241215', section: '3D', name: 'Sami Jahan Bin Ahmed' },
  'C243074 - Sumaya 3B': { id: 'C243074', section: '3B', name: 'Sumaya' },
  'zahra Akter Mim __C252102__3D': { id: 'C252102', section: '3D', name: 'zahra Akter Mim' },
  '(3A - C253002) Sumaiya Momo': { id: 'C253002', section: '3A', name: 'Sumaiya Momo' },
  'C253016 , 3B': { id: 'C253016', section: '3B' },
  'Md. Rahim C231045 (Host)': { id: 'C231045', name: 'Md. Rahim' },
};

async function run() {
  process.stdout.write('\nparser\n');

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
    assert.strictEqual(parseParticipant('C253016 , 3B').idKey, parseParticipant('C253016, 3B').idKey);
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

  process.stdout.write('\nmeeting input\n');

  await test('reads IDs from links, spaced IDs and bare IDs', () => {
    assert.strictEqual(parseMeetingInput('https://us05web.zoom.us/j/12345678901?pwd=x', '').meetingId, '12345678901');
    assert.strictEqual(parseMeetingInput('us05web.zoom.us/j/12345678901', '').meetingId, '12345678901');
    assert.strictEqual(parseMeetingInput('123 4567 8901', '').meetingId, '12345678901');
    assert.strictEqual(parseMeetingInput('123-4567-8901', '').meetingId, '12345678901');
  });

  await test('takes the passcode out of the link', () => {
    assert.strictEqual(parseMeetingInput('https://us05web.zoom.us/j/12345678901?pwd=abc123', '').passcode, 'abc123');
  });

  await test('never logs the passcode', () => {
    const logged = maskJoinUrl(parseMeetingInput('https://us05web.zoom.us/j/12345678901?pwd=topsecret', ''));
    assert.ok(!logged.includes('topsecret'), logged);
    assert.ok(logged.includes('pwd=***'));
  });

  await test('rejects non-Zoom and unusable input', () => {
    assert.throws(() => parseMeetingInput('https://meet.google.com/abc', ''));
    assert.throws(() => parseMeetingInput('hello', ''));
    assert.throws(() => parseMeetingInput('', ''));
  });

  process.stdout.write('\nroster\n');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zab-'));
  const rosterFile = path.join(tmp, 'students.csv');
  fs.writeFileSync(
    rosterFile,
    'id,name,section\nC253033,Nusrat Jahan,3B\nC253016,Rafi Khan,3B\nC211064R,Ishraq Ahmed,3D\nC999999,Never Shows,3A\n',
    'utf8'
  );
  const roster = loadRoster(rosterFile);

  await test('loads the class list', () => {
    assert.strictEqual(roster.students.length, 4);
    assert.strictEqual(roster.problems.length, 0);
  });

  await test('matches a participant by ID even when the prefix differs', () => {
    assert.strictEqual(matchStudent(roster, parseParticipant('253033 Nusrat')).id, 'C253033');
  });

  await test('fills in a name the display name did not contain', () => {
    assert.strictEqual(matchStudent(roster, parseParticipant('C253016 , 3B')).name, 'Rafi Khan');
  });

  await test('returns null for someone not on the list', () => {
    assert.strictEqual(matchStudent(roster, parseParticipant('C777777 Random')), null);
  });

  await test('reads quoted CSV fields and a BOM', () => {
    const rows = parseCsv('﻿id,name\nC1,"Khan, Rafi"\n');
    assert.deepStrictEqual(rows[1], ['C1', 'Khan, Rafi']);
  });

  await test('flags bad roster rows instead of throwing', () => {
    const bad = path.join(tmp, 'bad.csv');
    fs.writeFileSync(bad, 'id,name,section\n,No ID Here,3B\nC253033,A,3B\nC253033,Duplicate,3B\n', 'utf8');
    const loaded = loadRoster(bad);
    assert.strictEqual(loaded.students.length, 1);
    assert.strictEqual(loaded.problems.length, 2);
  });

  await test('returns null when there is no roster file', () => {
    assert.strictEqual(loadRoster(path.join(tmp, 'missing.csv')), null);
  });

  process.stdout.write('\nsnapshot merging\n');

  await test('drops the bot and merges a student on two devices', () => {
    const session = new Session({ label: 'T', roster, botName: 'Class Attendance', threshold: 75 });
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
    const session = new Session({ roster, botName: 'Class Attendance' });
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
    const session = new Session({ roster, botName: 'Class Attendance' });
    const snap = session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] });
    assert.strictEqual(snap.absent.length, 3);
    assert.ok(snap.absent.some(s => s.id === 'C999999'));
  });

  await test('flags someone captured who is not on the roster', () => {
    const session = new Session({ roster, botName: 'Class Attendance' });
    const snap = session.addSnap({ entries: [{ raw: 'C777777 Gatecrasher' }] });
    assert.strictEqual(snap.unlisted.length, 1);
  });

  await test('computes presence across snapshots', () => {
    const session = new Session({ roster, botName: 'Class Attendance', threshold: 75 });
    // Present in 4 of 4, 1 of 4, and 0 of 4 respectively.
    for (let i = 0; i < 4; i += 1) {
      const entries = [{ raw: 'C253033 Nusrat' }];
      if (i === 0) entries.push({ raw: 'C253016 Rafi' });
      session.addSnap({ entries });
    }
    const rows = session.summary();
    const always = rows.find(r => r.id === 'C253033');
    const once = rows.find(r => r.id === 'C253016');
    const never = rows.find(r => r.id === 'C999999');

    assert.strictEqual(always.percent, 100);
    assert.strictEqual(always.status, 'Present');
    assert.strictEqual(once.percent, 25);
    assert.strictEqual(once.status, 'Partial');
    assert.strictEqual(never.percent, 0);
    assert.strictEqual(never.status, 'Absent');
  });

  await test('a short snapshot does not erase earlier attendance', () => {
    // Reproduces the 89 / 24 / 24 / 90 run: the short reads must not make
    // students who were present in the full reads disappear from the summary.
    const session = new Session({ roster, botName: 'Class Attendance', threshold: 50 });
    const everyone = ['C253033 Nusrat', 'C253016 Rafi', 'C211064R Ishraq'];
    session.addSnap({ entries: everyone.map(raw => ({ raw })) });
    session.addSnap({ entries: [{ raw: 'C211064R Ishraq' }] });
    session.addSnap({ entries: everyone.map(raw => ({ raw })) });

    const rows = session.summary();
    assert.strictEqual(rows.find(r => r.id === 'C253033').presentCount, 2);
    assert.strictEqual(rows.find(r => r.id === 'C211064R').presentCount, 3);
    assert.strictEqual(rows.find(r => r.id === 'C253033').status, 'Present');
  });

  await test('dropping a short snapshot restores the real presence figures', () => {
    const session = new Session({ roster, botName: 'Class Attendance', threshold: 75 });
    const everyone = [{ raw: 'C253033 Nusrat' }, { raw: 'C253016 Rafi' }];
    session.addSnap({ entries: everyone });
    session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] }); // short read
    session.addSnap({ entries: everyone });
    session.addSnap({ entries: everyone });

    const before = session.summary().find(r => r.id === 'C253016');
    assert.strictEqual(before.percent, 75);

    const removed = session.dropSnap(2);
    assert.strictEqual(removed.captured.length, 1);
    assert.deepStrictEqual(session.snaps.map(s2 => s2.index), [1, 2, 3], 'snapshots not renumbered');

    const after = session.summary().find(r => r.id === 'C253016');
    assert.strictEqual(after.percent, 100);
    assert.strictEqual(after.totalSnaps, 3);
  });

  await test('dropping out-of-range or from an empty run is refused', () => {
    const empty = new Session({ roster, botName: 'Class Attendance' });
    assert.strictEqual(empty.dropSnap(1), null);
    empty.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] });
    assert.strictEqual(empty.dropSnap(0), null);
    assert.strictEqual(empty.dropSnap(99), null);
    assert.strictEqual(empty.snapCount, 1, 'a refused drop must not remove anything');
  });

  process.stdout.write('\nworkbook\n');

  await test('writes a workbook that reads back with the right sheets and rows', async () => {
    const session = new Session({ label: 'Class', roster, botName: 'Class Attendance', threshold: 75 });
    session.addSnap({
      entries: [
        { raw: 'Class Attendance (Me)' },
        { raw: 'C253033(3B) Nusrat' },
        { raw: 'C253016 , 3B' },
        { raw: 'C253016, 3B' },
        { raw: 'C211064R Ishraq', group: WAITING_ROOM },
      ],
      expected: 5,
    });
    session.addSnap({ entries: [{ raw: 'C253033(3B) Nusrat' }], expected: 2 });

    const { filePath, rows } = await writeSessionWorkbook(session, { exportsDir: tmp });
    assert.ok(fs.existsSync(filePath), 'workbook not written');

    const ExcelJS = require('exceljs');
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(filePath);

    const names = book.worksheets.map(w => w.name);
    assert.deepStrictEqual(names, ['Summary', 'Snap 1', 'Snap 2', 'Run Info']);

    const summary = book.getWorksheet('Summary');
    // 4 roster students, nobody extra captured.
    assert.strictEqual(summary.rowCount, 5, `summary had ${summary.rowCount} rows`);

    const header = summary.getRow(1).values.filter(Boolean);
    assert.ok(header.includes('S1') && header.includes('S2'), 'per-snapshot columns missing');
    assert.ok(header.includes('Presence %'));

    // The bot must not appear anywhere in the output.
    let botFound = false;
    book.eachSheet(sheet =>
      sheet.eachRow(row =>
        row.eachCell(cell => {
          if (String(cell.value || '').includes('Class Attendance (Me)')) botFound = true;
        })
      )
    );
    assert.ok(!botFound, 'the bot appeared in the workbook');

    const nusrat = rows.find(r => r.id === 'C253033');
    assert.strictEqual(nusrat.presentCount, 2);
    assert.strictEqual(nusrat.status, 'Present');
    const rafi = rows.find(r => r.id === 'C253016');
    assert.strictEqual(rafi.raws.length, 2, 'both device names should be kept');

    const csvPath = writeSummaryCsv(session, rows, { exportsDir: tmp });
    assert.ok(fs.readFileSync(csvPath, 'utf8').includes('C253033'));
  });

  await test('works with no roster at all', async () => {
    const session = new Session({ label: 'NoRoster', roster: null, botName: 'Class Attendance' });
    session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }, { raw: 'Someone With No Id' }] });
    const { filePath, rows } = await writeSessionWorkbook(session, { exportsDir: tmp });
    assert.ok(fs.existsSync(filePath));
    assert.strictEqual(rows.length, 2);
    assert.ok(rows.every(r => r.status !== 'Absent'));
  });

  await test('filenames use local time, not UTC', () => {
    const stamp = localFileStamp(new Date('2026-11-26T15:22:15Z'));
    const expectedHour = String(new Date('2026-11-26T15:22:15Z').getHours()).padStart(2, '0');
    assert.ok(stamp.includes(`_${expectedHour}22`), `stamp was ${stamp}`);
  });

  fs.rmSync(tmp, { recursive: true, force: true });

  process.stdout.write(`\n${passed} passed, ${failed} failed\n\n`);
  if (failed > 0) process.exit(1);
}

run().catch(error => {
  process.stderr.write(`test runner crashed: ${error.stack}\n`);
  process.exit(1);
});
