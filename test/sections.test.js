'use strict';

const assert = require('assert');
const fs = require('fs');
const ExcelJS = require('exceljs');

const { createSectionMatcher, parseSectionList } = require('../src/attendance/sections');
const { parseParticipant } = require('../src/attendance/display-name');
const { Session } = require('../src/attendance/session');
const { writeSessionWorkbook, writeSectionWorkbooks } = require('../src/report/excel');
const { makeTempDir, removeTempDir, SECTIONS } = require('./fixtures');

module.exports = async ({ test }) => {
  const matcher = createSectionMatcher(SECTIONS);

  await test('reads a section list in any reasonable form', () => {
    assert.deepStrictEqual(parseSectionList('AM,BM'), ['AM', 'BM']);
    assert.deepStrictEqual(parseSectionList('am bm'), ['AM', 'BM']);
    assert.deepStrictEqual(parseSectionList(['am', ' bm ']), ['AM', 'BM']);
    assert.deepStrictEqual(parseSectionList(''), []);
  });

  await test('matches a two-letter section, which the old pattern could not', () => {
    for (const [text, expected] of [
      ['3AM', 'AM'],
      ['3bm', 'BM'],
      ['(3CM)', 'CM'],
      ['_3DM_', 'DM'],
      ['3 DM', 'DM'],
      ['3-C-M', 'CM'],
    ]) {
      const found = matcher.match(text);
      assert.ok(found, `no match for ${text}`);
      assert.strictEqual(found.section, expected);
      assert.strictEqual(found.known, true);
    }
  });

  await test('the leading digit is the semester, not part of the section', () => {
    // 1DM, 2DM and 3DM are the same section as students move up a semester.
    for (const text of ['1DM', '2DM', '3DM', '1-DM', '2 dm']) {
      assert.strictEqual(matcher.match(text).section, 'DM', text);
    }
    assert.strictEqual(matcher.match('2BM').section, 'BM');
  });

  await test('resolves a bare section code written without the semester', () => {
    assert.strictEqual(matcher.match('Trishan Das CM').section, 'CM');
    assert.strictEqual(matcher.match('DM Rahman').section, 'DM');
  });

  await test('a number in front stops a time being read as a section', () => {
    // "10 AM" is a time, not section AM. Semesters only run 1 to 8, so "9AM"
    // is not a section either.
    assert.strictEqual(matcher.match('10 AM class'), null);
    assert.strictEqual(matcher.match('9AM'), null);
    assert.strictEqual(matcher.match('meeting at 11 AM'), null);
  });

  await test('lowercase prose is not mistaken for a section', () => {
    assert.strictEqual(matcher.match('i am sadman'), null);
    assert.strictEqual(matcher.match('Md Am Khan'), null);
  });

  await test('an unexpected section is kept but flagged', () => {
    const found = matcher.match('3XM something');
    assert.strictEqual(found.section, 'XM');
    assert.strictEqual(found.known, false, 'an oddity should stay visible, not be dropped');
  });

  await test('a code configured with its own digit is matched literally', () => {
    const literal = createSectionMatcher('3CM');
    assert.strictEqual(literal.match('Someone 3CM').section, '3CM');
    // Without a configured bare form, "CM" alone falls through to the generic
    // pattern, which needs a semester digit, so nothing is matched.
    assert.strictEqual(literal.match('Someone CM'), null);
  });

  await test('with no configured sections it still finds one in a name', () => {
    const generic = createSectionMatcher('');
    assert.strictEqual(generic.match('C253061 3CM').section, 'CM');
    assert.strictEqual(generic.match('nothing here'), null);
  });

  await test('a student ID is never read as a section', () => {
    for (const raw of ['C211064R', 'C253033', '253152', 'C-253033']) {
      assert.strictEqual(parseParticipant(raw, { sections: matcher }).section, '', raw);
    }
  });

  await test('the class list supplies the section when the name has none', () => {
    const dir = makeTempDir();
    const rosterPath = `${dir}/students.csv`;
    fs.writeFileSync(rosterPath, 'id,name,section\nC233094,Quiet Student,AM\n', 'utf8');
    // eslint-disable-next-line global-require
    const { loadRoster } = require('../src/attendance/class-list');
    const session = new Session({
      roster: loadRoster(rosterPath),
      botName: 'Class Attendance',
      sections: SECTIONS,
    });
    const snap = session.addSnap({ entries: [{ raw: 'C233094' }] });
    assert.strictEqual(snap.captured[0].section, 'AM', 'section should come from the class list');
    removeTempDir(dir);
  });

  await test('named accounts are left out entirely', () => {
    const session = new Session({
      botName: 'Class Attendance',
      sections: SECTIONS,
      ignoreNames: 'BdREN vSession host',
    });
    const snap = session.addSnap({
      entries: [{ raw: 'BdREN vSession host' }, { raw: 'C253061(3CM)' }],
    });
    assert.strictEqual(snap.ignored, 1);
    assert.strictEqual(snap.captured.length, 1);
  });

  await test('the summary groups students by section, blanks last', () => {
    const session = new Session({ botName: 'Bot', sections: SECTIONS });
    session.addSnap({
      entries: [
        { raw: 'C253061(3CM)' },
        { raw: 'Imam_3DM_C211064R' },
        { raw: 'C233094' },
        { raw: '(3AM - C253002) Sumaiya' },
        { raw: '3BM_C221170_Farhan' },
        { raw: '3XM C999111 Oddity' },
      ],
    });
    assert.deepStrictEqual(
      session.summary().map(row => row.section),
      ['AM', 'BM', 'CM', 'DM', 'XM', ''],
      'configured order first, then anything unexpected, then no section'
    );
  });

  await test('the workbook gets one sheet per section', async () => {
    const dir = makeTempDir();
    const session = new Session({ label: 'Class', botName: 'Bot', sections: SECTIONS });
    session.addSnap({
      entries: [
        { raw: '(3AM - C253002) Sumaiya' },
        { raw: '3BM_C221170_Farhan' },
        { raw: 'C253061(3CM)' },
        { raw: 'Imam_3DM_C211064R' },
        { raw: 'C233094' },
      ],
    });

    const { filePath } = await writeSessionWorkbook(session, { exportsDir: dir });
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(filePath);

    assert.deepStrictEqual(book.worksheets.map(sheet => sheet.name), [
      'Summary', 'AM', 'BM', 'CM', 'DM', 'No Section', 'Snap 1', 'Run Info',
    ]);

    // One header row plus one student on each section sheet.
    for (const name of ['AM', 'BM', 'CM', 'DM', 'No Section']) {
      assert.strictEqual(book.getWorksheet(name).rowCount, 2, `${name} should hold one student`);
    }
    // A section sheet does not repeat the section in every row.
    const header = book.getWorksheet('AM').getRow(1).values.filter(Boolean);
    assert.ok(!header.includes('Section'), 'section column is redundant on a section sheet');
    assert.ok(book.getWorksheet('Summary').getRow(1).values.includes('Section'));

    removeTempDir(dir);
  });

  await test('--split-files writes one workbook per section', async () => {
    const dir = makeTempDir();
    const session = new Session({ label: 'CSE-3101', botName: 'Bot', sections: SECTIONS });
    session.addSnap({
      entries: [{ raw: '(3AM - C253002) Sumaiya' }, { raw: 'Imam_3DM_C211064R' }],
    });

    const written = await writeSectionWorkbooks(session, { exportsDir: dir });
    assert.deepStrictEqual(written.map(entry => entry.section), ['AM', 'DM']);
    for (const entry of written) {
      assert.ok(fs.existsSync(entry.filePath), `${entry.section} file missing`);
      assert.ok(entry.filePath.includes(entry.section), entry.filePath);
      assert.strictEqual(entry.count, 1);
    }
    removeTempDir(dir);
  });
};
