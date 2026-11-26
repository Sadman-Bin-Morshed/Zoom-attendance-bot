'use strict';

const fs = require('fs');
const path = require('path');
const { localFileStamp } = require('../util/local-time');

// A flat one-row-per-student summary, for importing somewhere else. The Excel
// workbook is the full record; this is the version other tools can read.
function writeSummaryCsv(session, rows, { exportsDir, filePath }) {
  fs.mkdirSync(exportsDir, { recursive: true });
  const target =
    filePath ||
    path.join(
      exportsDir,
      `Attendance_${String(session.label).replace(/[^a-zA-Z0-9_-]/g, '_')}_${localFileStamp(session.startedAt)}.csv`
    );

  const escape = value => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const header = ['Student ID', 'Student Name', 'Section', 'Snapshots Present', 'Total Snapshots', 'Presence %', 'Status'];
  const lines = [header.join(',')];
  rows.forEach(row => {
    lines.push(
      [row.id, row.name, row.section, row.presentCount, row.totalSnaps, row.percent, row.status]
        .map(escape)
        .join(',')
    );
  });

  fs.writeFileSync(target, `${lines.join('\n')}\n`, 'utf8');
  return target;
}

module.exports = { writeSummaryCsv };
