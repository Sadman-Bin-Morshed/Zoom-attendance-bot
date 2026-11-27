'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// Display names taken verbatim from this project's own earlier exports, with
// the ID, section and name each one should resolve to. These pin the formats
// the bot has actually met, so a future change to the parser cannot quietly
// break them.
const SECTIONS = 'AM,BM,CM,DM';

// Display names taken verbatim from this project's own exports, with the ID,
// section and name each one should resolve to. These pin the formats the bot
// has actually met, so a change to the parser cannot quietly break them.
//
// A section is its letter code: AM, BM, CM, DM. Any digit in front is the
// SEMESTER, so "3DM" and "1DM" are both section DM. An earlier version matched
// a digit and one letter only, so every section went undetected and ended up
// stuck inside the student's name instead.
const REAL_DISPLAY_NAMES = {
  'Demo_3DM_C211064R': { id: 'C211064R', section: 'DM', name: 'Demo' },
  'Demo name (C231024) 3cm': { id: 'C231024', section: 'CM', name: 'Demo name' },
  'c231045 3cm': { id: 'C231045', section: 'CM', name: '' },
  '3DM C231248R(Mainuddin)': { id: 'C231248R', section: 'DM', name: 'Mainuddin' },
  C233094: { id: 'C233094', section: '', name: '' },
  '(C_233109) Shakhawatul Islam': { id: 'C233109', section: '', name: 'Shakhawatul Islam' },
  '3DM C241066 Example User': { id: 'C241066', section: 'DM', name: 'Example User' },
  'testy_C243205_3DM': { id: 'C243205', section: 'DM', name: 'testy' },
  'C253063---(3CM)': { id: 'C253063', section: 'CM', name: '' },
  'Demo Person C253093 CM': { id: 'C253093', section: 'CM', name: 'Demo Person' },
  'C253103-3CM': { id: 'C253103', section: 'CM', name: '' },
  'C253132_3DM_Sample Person': { id: 'C253132', section: 'DM', name: 'Sample Person' },
  '3DM - C253145': { id: 'C253145', section: 'DM', name: '' },
  '3BM_C221170_Example Person Chy': { id: 'C221170', section: 'BM', name: 'Example Person Chy' },
  '(3AM - C253002) Demo Name': { id: 'C253002', section: 'AM', name: 'Demo Name' },
  'C253016 , 3BM': { id: 'C253016', section: 'BM', name: '' },
  'Md. Rahim C231045 (Host)': { id: 'C231045', section: '', name: 'Md. Rahim' },
};

const SAMPLE_CLASS_LIST =
  'id,name,section\n' +
  'C253033,Nusrat Jahan,BM\n' +
  'C253016,Rafi Khan,BM\n' +
  'C211064R,Ishraq Ahmed,DM\n' +
  'C999999,Never Shows,AM\n';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'zab-'));
}

function writeClassList(dir, contents = SAMPLE_CLASS_LIST, name = 'students.csv') {
  const target = path.join(dir, name);
  fs.writeFileSync(target, contents, 'utf8');
  return target;
}

function removeTempDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

module.exports = {
  SECTIONS,
  REAL_DISPLAY_NAMES,
  SAMPLE_CLASS_LIST,
  makeTempDir,
  writeClassList,
  removeTempDir,
};
