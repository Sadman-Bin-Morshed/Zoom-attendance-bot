'use strict';

// Working out which section a student belongs to from their Zoom display name.
//
// Sections here look like 3AM, 3BM, 3CM, 3DM: a year digit and a two-letter
// code. People write them inconsistently, so all of these have to resolve:
//
//   "Imam_3DM_C211064R"        3DM
//   "C253061(3CM)"             3CM
//   "Hasibul islam 3cm"        3CM
//   "Trishan Das C253093 CM"   3CM   (the year digit left off)
//   "3 DM C241066"             3DM
//
// Giving the known section names (SECTIONS in .env, or --sections) makes this
// reliable and lets a bare "CM" be resolved to "3CM". Without them a generic
// pattern still finds a digit followed by one or two letters.

// A section is identified by its letter code: AM, BM, CM, DM. Any digit in
// front of it is the SEMESTER, not part of the section, so "1DM", "2DM" and
// "3DM" are all section DM. Configuring the codes rather than "3DM" means the
// class list keeps working as students move up a semester.
//
// Real display names these have to handle:
//
//   "Imam_3DM_C211064R"        DM
//   "C253061(3CM)"             CM
//   "Hasibul islam 3cm"        CM
//   "Trishan Das C253093 CM"   CM   (no semester digit)
//   "3 DM C241066"             DM
//
// Anything else section-shaped is still reported, so an oddity stays visible.
const GENERIC_SECTION = /(?<![A-Za-z0-9])([1-8])[-_ ]?([A-Za-z]{1,2})(?![A-Za-z0-9])/;

const MAX_SEMESTER = 8;

function escapeChar(character) {
  return character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function spacedOut(text) {
  return text.split('').map(escapeChar).join('[-_ ]?');
}

// Guards so a number in front cannot turn into a section: in "10 AM" the "AM"
// is a time, not a section.
const NOT_AFTER_NUMBER = '(?<![A-Za-z0-9])(?<!\\d\\s)(?<!\\d)';

/** A section written exactly as configured, e.g. "3CM". Case does not matter. */
function literalPattern(code) {
  return new RegExp(`${NOT_AFTER_NUMBER}${spacedOut(code)}(?![A-Za-z0-9])`, 'i');
}

/** "DM" with its semester digit: 3DM, 1-D-M, "3 dm". Case does not matter. */
function withSemesterPattern(code) {
  return new RegExp(`${NOT_AFTER_NUMBER}[1-${MAX_SEMESTER}][-_ ]?${spacedOut(code)}(?![A-Za-z0-9])`, 'i');
}

/**
 * "DM" on its own, capitals only. Students who leave the semester off write
 * it in capitals; lowercase "am" and "dm" turn up inside ordinary words and
 * times ("i am ...", "7 pm"), so matching those would cause false positives.
 */
function barePattern(code) {
  return new RegExp(`${NOT_AFTER_NUMBER}${spacedOut(code)}(?![A-Za-z0-9])`);
}

function parseSectionList(value) {
  if (Array.isArray(value)) return value.map(name => String(name).trim().toUpperCase()).filter(Boolean);
  return String(value || '')
    .split(/[,;\s]+/)
    .map(name => name.trim().toUpperCase())
    .filter(Boolean);
}

/**
 * Builds a matcher for a set of section codes. With none given it falls back
 * to the generic pattern alone.
 */
function createSectionMatcher(sectionNames) {
  const known = parseSectionList(sectionNames);

  const patterns = known.map(code => {
    // A code configured with its own digit ("3CM") is matched exactly as
    // written. Only a bare code ("CM") gets an optional semester digit.
    const carriesItsOwnDigit = /^[0-9]/.test(code);
    return {
      code,
      primary: carriesItsOwnDigit ? literalPattern(code) : withSemesterPattern(code),
      bare: carriesItsOwnDigit ? null : barePattern(code),
    };
  });

  function match(text) {
    const haystack = String(text || '');

    for (const entry of patterns) {
      const found = haystack.match(entry.primary);
      if (found) {
        return { section: entry.code, start: found.index, end: found.index + found[0].length, known: true };
      }
    }

    for (const entry of patterns) {
      if (!entry.bare) continue;
      const found = haystack.match(entry.bare);
      if (found) {
        return { section: entry.code, start: found.index, end: found.index + found[0].length, known: true };
      }
    }

    const generic = haystack.match(GENERIC_SECTION);
    if (generic) {
      const code = generic[2].toUpperCase();
      // The semester digit is dropped here too, so an unconfigured "2XM" is
      // reported as XM rather than as a new section for every semester.
      return {
        section: code,
        start: generic.index,
        end: generic.index + generic[0].length,
        known: known.length === 0 || known.includes(code),
      };
    }

    return null;
  }

  return { known, match };
}

module.exports = { createSectionMatcher, parseSectionList, GENERIC_SECTION };
