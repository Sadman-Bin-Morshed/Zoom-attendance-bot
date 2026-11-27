'use strict';

const assert = require('assert');
const fs = require('fs');
const ExcelJS = require('exceljs');

const { Session } = require('../src/attendance/session');
const { loadRoster } = require('../src/attendance/class-list');
const { WAITING_ROOM } = require('../src/attendance/groups');
const { writeSessionWorkbook } = require('../src/report/excel');
const { writeSummaryCsv } = require('../src/report/csv');
const { localFileStamp } = require('../src/util/local-time');
const { makeTempDir, writeClassList, removeTempDir } = require('./fixtures');

module.exports = async ({ test }) => {
  const dir = makeTempDir();
  const roster = loadRoster(writeClassList(dir));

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

    const { filePath, rows } = await writeSessionWorkbook(session, { exportsDir: dir });
    assert.ok(fs.existsSync(filePath), 'workbook not written');

    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(filePath);

    assert.deepStrictEqual(
      book.worksheets.map(sheet => sheet.name),
      ['Summary', 'AM', 'BM', 'DM', 'Snap 1', 'Snap 2', 'Run Info'],
      'a sheet per section the class list uses, then the snapshots'
    );

    const summary = book.getWorksheet('Summary');
    assert.strictEqual(summary.rowCount, 5, `summary had ${summary.rowCount} rows`);

    const header = summary.getRow(1).values.filter(Boolean);
    assert.ok(header.includes('S1') && header.includes('S2'), 'per-snapshot columns missing');
    assert.ok(header.includes('Presence %'));

    let botFound = false;
    book.eachSheet(sheet =>
      sheet.eachRow(row =>
        row.eachCell(cell => {
          if (String(cell.value || '').includes('Class Attendance (Me)')) botFound = true;
        })
      )
    );
    assert.ok(!botFound, 'the bot appeared in the workbook');

    const nusrat = rows.find(row => row.id === 'C253033');
    assert.strictEqual(nusrat.presentCount, 2);
    assert.strictEqual(nusrat.status, 'Present');
    assert.strictEqual(
      rows.find(row => row.id === 'C253016').raws.length,
      2,
      'both device names should be kept'
    );
  });

  await test('the waiting room is recorded on the snapshot sheet', async () => {
    const session = new Session({ label: 'W', roster, botName: 'Class Attendance' });
    session.addSnap({
      entries: [
        { raw: 'C253033 Nusrat', group: 'In the meeting' },
        { raw: 'C211064R Ishraq', group: WAITING_ROOM },
      ],
    });
    const { filePath } = await writeSessionWorkbook(session, { exportsDir: dir });
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(filePath);

    const values = [];
    book.getWorksheet('Snap 1').eachRow(row => row.eachCell(cell => values.push(String(cell.value))));
    assert.ok(values.includes('Waiting room'), 'waiting room not marked');
    assert.ok(values.includes('In the meeting'));
  });

  await test('writes a CSV summary', () => {
    const session = new Session({ label: 'C', roster, botName: 'Class Attendance' });
    session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }] });
    const csvPath = writeSummaryCsv(session, session.summary(), { exportsDir: dir });
    const text = fs.readFileSync(csvPath, 'utf8');
    assert.ok(text.startsWith('Student ID,Student Name,Section,'));
    assert.ok(text.includes('C253033'));
    assert.ok(text.includes('Absent'), 'absentees should be in the CSV too');
  });

  await test('works with no roster at all', async () => {
    const session = new Session({ label: 'NoRoster', roster: null, botName: 'Class Attendance' });
    session.addSnap({ entries: [{ raw: 'C253033 Nusrat' }, { raw: 'Someone With No Id' }] });
    const { filePath, rows } = await writeSessionWorkbook(session, { exportsDir: dir });
    assert.ok(fs.existsSync(filePath));
    assert.strictEqual(rows.length, 2);
    assert.ok(rows.every(row => row.status !== 'Absent'));
  });

  await test('filenames use local time, not UTC', () => {
    const moment = new Date('2026-11-26T15:22:15Z');
    const stamp = localFileStamp(moment);
    assert.ok(
      stamp.includes(`_${String(moment.getHours()).padStart(2, '0')}22`),
      `stamp was ${stamp}`
    );
  });

  removeTempDir(dir);
};
