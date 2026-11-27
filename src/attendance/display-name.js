'use strict';

const { createSectionMatcher } = require('./sections');

// Turns a free-form Zoom display name into { id, idKey, name, section }.
//
// Real display names seen in this project's own exports:
//   "C-253033(3CM)"                    -> C253033 / CM
//   "Demo_3DM_C211064R"                -> C211064R / DM / Demo
//   "3DM  C221151R"                    -> C221151R / DM
//   "Sample_253152_3DM"                -> 253152 / DM / Sample
//   "(3AM - C253002) Demo Name"        -> C253002 / AM / Demo Name
//   "Example (C221015) -3DM"           -> C221015 / DM / Example
//   "C253016 , 3BM"                    -> C253016 / BM / (name from class list)
//
// The old single regex /([A-Za-z]?\d{5,9})/ dropped the "C" from "C-253033"
// and the trailing "R" from "C211064R", and left the section stuck inside the
// name. Names shown here are placeholders, not real students.

// Optional single letter prefix, optional - or _ separator, 5-9 digits,
// optional single trailing letter. Surrounded by non-alphanumerics so it can
// never start part-way through a word.
const ID_PATTERN = /(?<![A-Za-z0-9])([A-Za-z])?[-_]?(\d{5,9})([A-Za-z])?(?![A-Za-z0-9])/;

// Section detection lives in sections.js, because section naming varies by
// institution and is worth configuring. It runs only after the student ID has
// been removed, so an ID can never be mistaken for a section.
const DEFAULT_SECTIONS = createSectionMatcher([]);

const ROLE_PATTERN =
  /\(\s*(?:host|co-?host|me|guest|instructor|teacher)(?:\s*,\s*(?:host|co-?host|me|guest|instructor|teacher))*\s*\)/gi;

const EMPTY_BRACKETS = /[([]\s*[-–—_,.:;\s]*[)\]]/g;

function stripEdges(value) {
  return String(value)
    .replace(/^[\s\-–—_,:;()[\]]+/, '')
    .replace(/[\s\-–—_,:;()[\]]+$/, '')
    .trim();
}

function cleanName(value) {
  return stripEdges(
    String(value)
      .replace(EMPTY_BRACKETS, ' ')
      .replace(/_+/g, ' ')
      .replace(/\s+/g, ' ')
  );
}

function cutOut(value, match) {
  return `${value.slice(0, match.index)} ${value.slice(match.index + match[0].length)}`;
}

// Comparison key. Digits only, so "253152" and "C253152" are the same student.
function idKeyOf(id) {
  const digits = String(id || '').replace(/\D/g, '');
  return digits || '';
}

function nameKeyOf(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseParticipant(rawName, options = {}) {
  const sections =
    options.sections && typeof options.sections.match === 'function'
      ? options.sections
      : DEFAULT_SECTIONS;

  const raw = typeof rawName === 'string' ? rawName : '';
  if (!raw.trim()) {
    return { id: '', idKey: '', name: '', section: '', raw };
  }

  let rest = raw.replace(ROLE_PATTERN, ' ');

  let id = '';
  const idMatch = rest.match(ID_PATTERN);
  if (idMatch) {
    const prefix = (idMatch[1] || '').toUpperCase();
    const digits = idMatch[2];
    const suffix = (idMatch[3] || '').toUpperCase();
    id = `${prefix}${digits}${suffix}`;
    rest = cutOut(rest, idMatch);
  }

  let section = '';
  const sectionMatch = sections.match(rest);
  if (sectionMatch) {
    section = sectionMatch.section;
    rest = `${rest.slice(0, sectionMatch.start)} ${rest.slice(sectionMatch.end)}`;
  }

  return {
    id,
    idKey: idKeyOf(id),
    name: cleanName(rest),
    section,
    raw,
  };
}

// The bot is a participant too. Zoom marks the signed-in account with "(Me)",
// and the bot joins under BOT_NAME, so both are treated as self.
function isSelf(raw, botName) {
  const text = String(raw || '');
  if (/\(\s*me\s*\)/i.test(text)) return true;
  const a = nameKeyOf(text.replace(ROLE_PATTERN, ' '));
  const b = nameKeyOf(botName);
  return Boolean(a) && Boolean(b) && a === b;
}

module.exports = { parseParticipant, isSelf, idKeyOf, nameKeyOf };
