'use strict';

const fs = require('fs');
const { idKeyOf, nameKeyOf } = require('./display-name');

// Minimal RFC4180 CSV reader. Avoids a dependency for one small file.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  const input = text.replace(/^﻿/, '');

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field);
  rows.push(row);

  return rows.filter(r => r.some(cell => String(cell).trim() !== ''));
}

const HEADER_ALIASES = {
  id: ['id', 'student id', 'studentid', 'student_id', 'roll', 'roll no', 'rollno', 'reg', 'registration'],
  name: ['name', 'student name', 'studentname', 'full name', 'fullname'],
  section: ['section', 'sec', 'group', 'batch'],
};

function resolveColumns(headerRow) {
  const normalized = headerRow.map(h => String(h).trim().toLowerCase());
  const columns = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const index = normalized.findIndex(h => aliases.includes(h));
    if (index !== -1) columns[field] = index;
  }
  return columns;
}

/**
 * Loads the class list. Returns null when no roster file exists, in which case
 * the bot simply reports who was seen and never claims anyone was absent.
 */
function loadRoster(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;

  const rows = parseCsv(fs.readFileSync(filePath, 'utf8'));
  if (rows.length === 0) return null;

  let columns = resolveColumns(rows[0]);
  let dataRows = rows.slice(1);

  // No recognisable header: assume id,name,section by position.
  if (columns.id === undefined) {
    columns = { id: 0, name: 1, section: 2 };
    dataRows = rows;
  }

  const students = [];
  const byIdKey = new Map();
  const byNameKey = new Map();
  const problems = [];

  dataRows.forEach((row, index) => {
    const rawId = String(row[columns.id] ?? '').trim();
    const name = String(columns.name !== undefined ? row[columns.name] ?? '' : '').trim();
    const section = String(columns.section !== undefined ? row[columns.section] ?? '' : '')
      .trim()
      .toUpperCase();

    const key = idKeyOf(rawId);
    if (!key) {
      problems.push(`line ${index + 2}: no usable student ID`);
      return;
    }
    if (byIdKey.has(key)) {
      problems.push(`line ${index + 2}: duplicate student ID ${rawId}`);
      return;
    }

    const student = { id: rawId.toUpperCase(), idKey: key, name, section };
    students.push(student);
    byIdKey.set(key, student);
    if (name) byNameKey.set(nameKeyOf(name), student);
  });

  return { path: filePath, students, byIdKey, byNameKey, problems };
}

/**
 * Finds the roster entry for a captured participant: by student ID first, then
 * by exact normalised name for students who typed no ID at all.
 */
function matchStudent(roster, participant) {
  if (!roster) return null;
  if (participant.idKey && roster.byIdKey.has(participant.idKey)) {
    return roster.byIdKey.get(participant.idKey);
  }
  const key = nameKeyOf(participant.name);
  if (key && roster.byNameKey.has(key)) {
    return roster.byNameKey.get(key);
  }
  return null;
}

/**
 * Narrows a class list to certain sections.
 *
 * A class that only section CM and DM attend would otherwise report every AM
 * and BM student as absent, which buries the real absentees.
 */
function restrictToSections(roster, sectionNames) {
  const wanted = (Array.isArray(sectionNames) ? sectionNames : String(sectionNames || '').split(','))
    .map(name => String(name).trim().toUpperCase())
    .filter(Boolean);

  if (!roster || wanted.length === 0) return roster;

  const students = roster.students.filter(student => wanted.includes(student.section));
  const byIdKey = new Map();
  const byNameKey = new Map();
  students.forEach(student => {
    byIdKey.set(student.idKey, student);
    if (student.name) byNameKey.set(nameKeyOf(student.name), student);
  });

  return { ...roster, students, byIdKey, byNameKey, restrictedTo: wanted };
}

module.exports = { loadRoster, matchStudent, parseCsv, restrictToSections };
