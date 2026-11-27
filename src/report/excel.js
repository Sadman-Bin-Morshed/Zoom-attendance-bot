'use strict';

const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
const { localTimestamp, localFileStamp, localClockTime } = require('../util/local-time');

const HEADER_FILL = 'FF1A73E8';
const STATUS_FILL = {
  Present: 'FFE6F4EA',
  Partial: 'FFFEF7E0',
  Absent: 'FFFCE8E6',
  Unlisted: 'FFE8EAED',
};
const STATUS_FONT = {
  Present: 'FF137333',
  Partial: 'FF8A6400',
  Absent: 'FFC5221F',
  Unlisted: 'FF3C4043',
};

function styleHeader(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  row.alignment = { vertical: 'middle', horizontal: 'center' };
  row.height = 22;
}

function buildFilePath({ exportsDir, label, startedAt }) {
  fs.mkdirSync(exportsDir, { recursive: true });
  const safeLabel = String(label || 'Class').replace(/[^a-zA-Z0-9_-]/g, '_') || 'Class';
  return path.join(exportsDir, `Attendance_${safeLabel}_${localFileStamp(startedAt)}.xlsx`);
}

/**
 * One attendance sheet: a row per student with a column per snapshot. Used for
 * the combined Summary and, with includeSection off, for each section's own
 * sheet, so every sheet reads identically.
 */
function addAttendanceSheet(book, session, rows, { name, includeSection = true }) {
  const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });

  const snapColumns = session.snaps.map(snap => ({
    header: `S${snap.index}`,
    key: `s${snap.index}`,
    width: 5,
  }));

  sheet.columns = [
    { header: '#', key: 'sl', width: 5 },
    { header: 'Student ID', key: 'id', width: 14 },
    { header: 'Student Name', key: 'name', width: 28 },
    ...(includeSection ? [{ header: 'Section', key: 'section', width: 9 }] : []),
    { header: 'Enrolment', key: 'enrolment', width: 19 },
    ...snapColumns,
    { header: 'Snapshots Present', key: 'present', width: 18 },
    { header: 'Presence %', key: 'percent', width: 12 },
    { header: 'Status', key: 'status', width: 11 },
    { header: 'Zoom Display Name(s)', key: 'raws', width: 42 },
  ];

  styleHeader(sheet.getRow(1));

  rows.forEach((row, index) => {
    const values = {
      sl: index + 1,
      id: row.id || '',
      name: row.name || '',
      section: row.section || '',
      enrolment: row.inRoster ? 'Listed' : 'Retake or recourse',
      present: `${row.presentCount} of ${row.totalSnaps}`,
      percent: row.percent / 100,
      status: row.status,
      raws: row.raws.join(' | '),
    };
    session.snaps.forEach(snap => {
      values[`s${snap.index}`] = row.seenIn.includes(snap.index) ? 'Y' : '';
    });

    const added = sheet.addRow(values);
    added.getCell('sl').alignment = { horizontal: 'center' };
    added.getCell('id').alignment = { horizontal: 'center' };
    if (includeSection) added.getCell('section').alignment = { horizontal: 'center' };
    added.getCell('enrolment').alignment = { horizontal: 'center' };
    if (!row.inRoster) added.getCell('enrolment').font = { italic: true, color: { argb: 'FF8A6400' } };
    added.getCell('percent').numFmt = '0%';
    added.getCell('percent').alignment = { horizontal: 'center' };
    session.snaps.forEach(snap => {
      added.getCell(`s${snap.index}`).alignment = { horizontal: 'center' };
    });

    const statusCell = added.getCell('status');
    statusCell.alignment = { horizontal: 'center' };
    if (STATUS_FILL[row.status]) {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_FILL[row.status] } };
      statusCell.font = { bold: true, color: { argb: STATUS_FONT[row.status] } };
    }
  });

  if (rows.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: sheet.columnCount },
    };
  }

  return sheet;
}

const NO_SECTION_SHEET = 'No Section';

// Excel refuses these characters in a sheet name, and caps it at 31 chars.
function safeSheetName(name) {
  return String(name).replace(/[\\/?*[\]:]/g, '-').slice(0, 31) || 'Section';
}

/**
 * Splits the summary into one sheet per section, so each section can be read,
 * printed or sent on its own. Students whose section is unknown get their own
 * sheet rather than being dropped.
 */
function addSectionSheets(book, session, rows) {
  const order = session.sectionOrder();
  const groups = new Map(order.map(section => [section, []]));
  const noSection = [];

  rows.forEach(row => {
    if (!row.section) {
      noSection.push(row);
      return;
    }
    if (!groups.has(row.section)) groups.set(row.section, []);
    groups.get(row.section).push(row);
  });

  const written = [];
  for (const [section, sectionRows] of groups) {
    if (sectionRows.length === 0) continue;
    addAttendanceSheet(book, session, sectionRows, {
      name: safeSheetName(section),
      includeSection: false,
    });
    written.push({ section, rows: sectionRows });
  }

  if (noSection.length > 0) {
    addAttendanceSheet(book, session, noSection, { name: NO_SECTION_SHEET, includeSection: false });
    written.push({ section: '', rows: noSection });
  }

  return written;
}

function addSnapSheet(book, session, snap) {
  const sheet = book.addWorksheet(`Snap ${snap.index}`, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: '#', key: 'sl', width: 5 },
    { header: 'Student ID', key: 'id', width: 14 },
    { header: 'Student Name', key: 'name', width: 28 },
    { header: 'Section', key: 'section', width: 9 },
    { header: 'Zoom Display Name', key: 'raw', width: 40 },
    { header: 'On Roster', key: 'listed', width: 11 },
    { header: 'Where', key: 'where', width: 15 },
    { header: 'Captured At', key: 'at', width: 14 },
  ];
  styleHeader(sheet.getRow(1));

  const at = localClockTime(snap.capturedAt);
  const ordered = [...snap.captured].sort((a, b) => {
    if (a.id && b.id) return a.id.localeCompare(b.id, undefined, { numeric: true });
    if (a.id) return -1;
    if (b.id) return 1;
    return String(a.name).localeCompare(String(b.name));
  });

  const writeRow = (record, where) => {
    const added = sheet.addRow({
      sl: sheet.rowCount,
      id: record.id || '',
      name: record.name || '',
      section: record.section || '',
      raw: record.raws.join(' | '),
      listed: session.roster ? (record.inRoster ? 'Yes' : 'No') : 'n/a',
      where,
      at,
    });
    added.getCell('sl').alignment = { horizontal: 'center' };
    added.getCell('id').alignment = { horizontal: 'center' };
    added.getCell('section').alignment = { horizontal: 'center' };
    added.getCell('listed').alignment = { horizontal: 'center' };
  };

  ordered.forEach(record => writeRow(record, 'In the meeting'));
  snap.waiting.forEach(record => writeRow(record, 'Waiting room'));

  if (sheet.rowCount > 1) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
  }
  return sheet;
}

function addRunSheet(book, session, rows) {
  const sheet = book.addWorksheet('Run Info');
  sheet.columns = [
    { header: 'Field', key: 'field', width: 26 },
    { header: 'Value', key: 'value', width: 54 },
  ];
  styleHeader(sheet.getRow(1));

  const present = rows.filter(r => r.status === 'Present').length;
  const partial = rows.filter(r => r.status === 'Partial').length;
  const absent = rows.filter(r => r.status === 'Absent').length;
  const unlisted = rows.filter(r => r.status === 'Unlisted').length;

  const facts = [
    ['Class label', session.label],
    ['Run started', localTimestamp(session.startedAt)],
    ['Workbook written', localTimestamp(new Date())],
    ['Snapshots taken', session.snapCount],
    ['Roster file', session.roster ? session.roster.path : 'none (absences not calculated)'],
    ['Sections', session.sections.known.join(', ') || 'detected from display names'],
    ['Roster size', session.roster ? session.roster.students.length : 'n/a'],
    ['Present', session.roster ? present : 'n/a'],
    ['Partial', session.roster ? partial : 'n/a'],
    ['Absent', session.roster ? absent : 'n/a'],
    ['Captured but not on roster', session.roster ? unlisted : 'n/a'],
    ['Presence threshold', `${session.threshold}% of snapshots`],
    ['Retake or recourse', `${rows.filter(row => !row.inRoster).length} captured but not on the class list`],
    ['Bot display name', session.botName],
  ];

  const order = [...session.sectionOrder(), ''];
  order.forEach(section => {
    const inSection = rows.filter(row => (row.section || '') === section);
    if (inSection.length === 0) return;
    const presentHere = inSection.filter(row => row.status === 'Present').length;
    const absentHere = inSection.filter(row => row.status === 'Absent').length;
    facts.push([
      section || 'No section',
      `${inSection.length} student(s): ${presentHere} present, ${absentHere} absent` +
        (session.sections.known.length > 0 && section && !session.sections.known.includes(section)
          ? '  (not one of the configured sections, check for a typo)'
          : ''),
    ]);
  });

  session.snaps.forEach(snap => {
    facts.push([
      `Snapshot ${snap.index}`,
      `${localClockTime(snap.capturedAt)} - captured ${snap.captured.length}` +
        (snap.expected ? ` of ${snap.expected} reported by Zoom` : '') +
        (snap.waiting.length ? `, ${snap.waiting.length} in waiting room` : '') +
        (snap.duplicatesMerged ? `, ${snap.duplicatesMerged} duplicate device(s) merged` : '') +
        (snap.ignored ? `, ${snap.ignored} ignored account(s)` : ''),
    ]);
  });

  facts.forEach(([field, value]) => {
    const row = sheet.addRow({ field, value });
    row.getCell('field').font = { bold: true };
  });

  return sheet;
}

/**
 * Writes one workbook for the whole run: Summary, then one sheet per snapshot,
 * then a Run Info sheet. Called after every snapshot, so the file on disk is
 * always current even if the run is interrupted.
 */
async function writeSessionWorkbook(session, { exportsDir, filePath }) {
  const target = filePath || buildFilePath({ exportsDir, label: session.label, startedAt: session.startedAt });

  const book = new ExcelJS.Workbook();
  book.creator = 'zoom-attendance-bot';
  book.created = session.startedAt;
  book.modified = new Date();

  const rows = session.summary();
  addAttendanceSheet(book, session, rows, { name: 'Summary', includeSection: true });
  addSectionSheets(book, session, rows);
  session.snaps.forEach(snap => addSnapSheet(book, session, snap));
  addRunSheet(book, session, rows);

  await book.xlsx.writeFile(target);
  return { filePath: target, rows };
}

/**
 * Writes one workbook per section, for sending each section on separately.
 * Each file holds only that section's students.
 */
async function writeSectionWorkbooks(session, { exportsDir }) {
  const rows = session.summary();
  const bySection = new Map();

  rows.forEach(row => {
    const key = row.section || NO_SECTION_SHEET;
    if (!bySection.has(key)) bySection.set(key, []);
    bySection.get(key).push(row);
  });

  const order = [...session.sectionOrder(), NO_SECTION_SHEET];
  const written = [];

  for (const section of order) {
    const sectionRows = bySection.get(section);
    if (!sectionRows || sectionRows.length === 0) continue;

    const book = new ExcelJS.Workbook();
    book.creator = 'zoom-attendance-bot';
    book.created = session.startedAt;
    book.modified = new Date();
    addAttendanceSheet(book, session, sectionRows, {
      name: safeSheetName(section),
      includeSection: false,
    });
    addRunSheet(book, session, sectionRows);

    const filePath = buildFilePath({
      exportsDir,
      label: `${session.label}_${section}`,
      startedAt: session.startedAt,
    });
    await book.xlsx.writeFile(filePath);
    written.push({ section, filePath, count: sectionRows.length });
  }

  return written;
}

module.exports = { writeSessionWorkbook, writeSectionWorkbooks, buildFilePath };
