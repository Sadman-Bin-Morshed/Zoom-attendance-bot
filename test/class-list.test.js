'use strict';

const assert = require('assert');
const path = require('path');
const {
  loadRoster,
  matchStudent,
  parseCsv,
  restrictToSections,
} = require('../src/attendance/class-list');
const { parseParticipant } = require('../src/attendance/display-name');
const { makeTempDir, writeClassList, removeTempDir } = require('./fixtures');

module.exports = async ({ test }) => {
  const dir = makeTempDir();
  const roster = loadRoster(writeClassList(dir));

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

  await test('accepts alternative header names', () => {
    const alt = loadRoster(
      writeClassList(dir, 'Roll No,Student Name,Group\nC253033,Nusrat,3B\n', 'alt.csv')
    );
    assert.strictEqual(alt.students.length, 1);
    assert.strictEqual(alt.students[0].name, 'Nusrat');
    assert.strictEqual(alt.students[0].section, '3B');
  });

  await test('falls back to id,name,section by position when there is no header', () => {
    const headerless = loadRoster(writeClassList(dir, 'C253033,Nusrat,3B\n', 'noheader.csv'));
    assert.strictEqual(headerless.students.length, 1);
    assert.strictEqual(headerless.students[0].id, 'C253033');
  });

  await test('reads quoted CSV fields and a BOM', () => {
    const rows = parseCsv('﻿id,name\nC1,"Khan, Rafi"\n');
    assert.deepStrictEqual(rows[1], ['C1', 'Khan, Rafi']);
  });

  await test('flags bad roster rows instead of throwing', () => {
    const bad = loadRoster(
      writeClassList(
        dir,
        'id,name,section\n,No ID Here,3B\nC253033,A,3B\nC253033,Duplicate,3B\n',
        'bad.csv'
      )
    );
    assert.strictEqual(bad.students.length, 1);
    assert.strictEqual(bad.problems.length, 2);
  });

  await test('returns null when there is no roster file', () => {
    assert.strictEqual(loadRoster(path.join(dir, 'missing.csv')), null);
    assert.strictEqual(loadRoster(null), null);
  });

  await test('restricting to sections keeps only those students', () => {
    // A class only CM and DM attend should not report every AM student absent.
    const only = restrictToSections(roster, 'BM');
    assert.strictEqual(only.students.length, 2);
    assert.ok(only.students.every(student => student.section === 'BM'));
    assert.deepStrictEqual(only.restrictedTo, ['BM']);
    assert.ok(only.byIdKey.has('253033'), 'lookups must still work after narrowing');
    assert.strictEqual(matchStudent(only, parseParticipant('C999999 Never')), null);
  });

  await test('restricting accepts several sections, and no-op cases', () => {
    assert.strictEqual(restrictToSections(roster, 'BM,DM').students.length, 3);
    assert.strictEqual(restrictToSections(roster, 'bm , dm').students.length, 3);
    assert.strictEqual(restrictToSections(roster, '').students.length, roster.students.length);
    assert.strictEqual(restrictToSections(null, 'BM'), null);
  });

  removeTempDir(dir);
};
