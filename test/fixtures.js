'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// Display names taken verbatim from this project's own earlier exports, with
// the ID, section and name each one should resolve to. These pin the formats
// the bot has actually met, so a future change to the parser cannot quietly
// break them.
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

const SAMPLE_CLASS_LIST =
  'id,name,section\n' +
  'C253033,Nusrat Jahan,3B\n' +
  'C253016,Rafi Khan,3B\n' +
  'C211064R,Ishraq Ahmed,3D\n' +
  'C999999,Never Shows,3A\n';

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
  REAL_DISPLAY_NAMES,
  SAMPLE_CLASS_LIST,
  makeTempDir,
  writeClassList,
  removeTempDir,
};
