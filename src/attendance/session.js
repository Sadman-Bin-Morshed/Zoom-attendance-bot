'use strict';

const { parseParticipant, isSelf, nameKeyOf } = require('./display-name');
const { matchStudent } = require('./class-list');
const { IN_MEETING, WAITING_ROOM } = require('./groups');
const { createSectionMatcher } = require('./sections');

/**
 * Holds every snapshot taken during one run and works out, per student, how
 * many snapshots they appeared in.
 */
/**
 * Orders rows by section, then student ID. Sections come in the configured
 * order, anything unexpected after them, and students with no section last, so
 * each section's students sit together in the Summary sheet.
 */
function compareBySectionThenId(order) {
  const rank = new Map(order.map((section, index) => [section, index]));
  const positionOf = section => (section && rank.has(section) ? rank.get(section) : order.length + (section ? 0 : 1));

  return (a, b) => {
    const bySection = positionOf(a.section) - positionOf(b.section);
    if (bySection !== 0) return bySection;
    if (a.section !== b.section) return String(a.section).localeCompare(String(b.section));
    if (a.id && b.id) return a.id.localeCompare(b.id, undefined, { numeric: true });
    if (a.id) return -1;
    if (b.id) return 1;
    return String(a.name).localeCompare(String(b.name));
  };
}

class Session {
  constructor({
    label = 'Class',
    roster = null,
    botName = '',
    threshold = 75,
    sections = '',
    ignoreNames = '',
  } = {}) {
    this.label = label;
    this.roster = roster;
    this.botName = botName;
    this.threshold = threshold;
    this.sections = createSectionMatcher(sections);
    this.ignoreNames = (Array.isArray(ignoreNames) ? ignoreNames : String(ignoreNames).split(','))
      .map(name => String(name).trim().toLowerCase())
      .filter(Boolean);
    this.startedAt = new Date();
    this.snaps = [];
  }

  /** Section names in configured order, then any others found, blanks last. */
  sectionOrder() {
    const seen = new Set(this.sections.known);
    const extra = new Set();
    const collect = section => {
      if (section && !seen.has(section)) extra.add(section);
    };
    this.snaps.forEach(snap => snap.captured.forEach(record => collect(record.section)));
    if (this.roster) this.roster.students.forEach(student => collect(student.section));
    return [...this.sections.known, ...[...extra].sort()];
  }

  /** True for platform or host accounts the user has asked to leave out. */
  isIgnored(raw) {
    const text = String(raw || '').trim().toLowerCase();
    return this.ignoreNames.some(name => text === name || text.includes(name));
  }

  get snapCount() {
    return this.snaps.length;
  }

  get lastSnap() {
    return this.snaps[this.snaps.length - 1] || null;
  }

  /**
   * Adds one snapshot. Entries arriving as { raw, group } are parsed, the bot
   * itself is dropped, and people who joined twice (phone plus laptop) are
   * merged into a single attendee keyed on student ID.
   */
  addSnap({ entries = [], expected = null, capturedAt = new Date() } = {}) {
    const attendees = new Map();
    const waiting = new Map();
    let selfDropped = 0;
    let ignored = 0;

    for (const entry of entries) {
      const raw = typeof entry === 'string' ? entry : entry.raw;
      const group = (typeof entry === 'object' && entry.group) || IN_MEETING;
      if (!raw || !String(raw).trim()) continue;

      if (isSelf(raw, this.botName)) {
        selfDropped += 1;
        continue;
      }
      if (this.isIgnored(raw)) {
        ignored += 1;
        continue;
      }

      const parsed = parseParticipant(raw, { sections: this.sections });
      const student = matchStudent(this.roster, parsed);

      const record = {
        id: student ? student.id : parsed.id,
        idKey: student ? student.idKey : parsed.idKey,
        // The class list is authoritative: it carries the student's full name
        // and real section. A Zoom display name is a nickname at best, and
        // often just an ID, so it is only the fallback.
        name: (student && student.name) || parsed.name || '',
        // Retake and recourse students are not on the list. Where their
        // display name says which section they are sitting with, they join it;
        // otherwise they are left unassigned rather than guessed at.
        section: (student && student.section) || parsed.section || '',
        inRoster: Boolean(student),
        raws: [String(raw)],
      };

      const key = record.idKey || `name:${nameKeyOf(record.name)}` || `raw:${raw}`;
      const bucket = group === WAITING_ROOM ? waiting : attendees;
      const existing = bucket.get(key);

      if (existing) {
        // Same student on a second device: keep one row, remember both names.
        if (!existing.raws.includes(String(raw))) existing.raws.push(String(raw));
        if (!existing.name && record.name) existing.name = record.name;
        if (!existing.section && record.section) existing.section = record.section;
        if (!existing.inRoster && record.inRoster) existing.inRoster = true;
      } else {
        bucket.set(key, record);
      }
    }

    const captured = [...attendees.values()];
    const duplicatesMerged = captured.reduce((sum, r) => sum + (r.raws.length - 1), 0);

    const snap = {
      index: this.snaps.length + 1,
      capturedAt,
      expected,
      captured,
      ignored,
      waiting: [...waiting.values()],
      selfDropped,
      duplicatesMerged,
      unlisted: this.roster ? captured.filter(r => !r.inRoster) : [],
      absent: this.roster
        ? this.roster.students.filter(s => !attendees.has(s.idKey))
        : [],
    };

    this.snaps.push(snap);
    return snap;
  }

  /**
   * Discards a snapshot and renumbers the rest, so the per-snapshot columns
   * stay contiguous.
   *
   * A snapshot that read only part of the roster is bad data, and leaving it in
   * drags everyone who was genuinely present down towards Partial. Removing it
   * is better than averaging it in.
   */
  dropSnap(index = this.snapCount) {
    if (this.snapCount === 0) return null;
    const position = index - 1;
    if (position < 0 || position >= this.snaps.length) return null;

    const [removed] = this.snaps.splice(position, 1);
    this.snaps.forEach((snap, i) => {
      snap.index = i + 1;
    });
    return removed;
  }

  /**
   * One row per student: the roster if there is one, plus anyone captured who
   * is not on it. Includes a per-snapshot presence grid.
   */
  summary() {
    const rows = new Map();

    const ensure = seed => {
      if (!rows.has(seed.key)) {
        rows.set(seed.key, {
          key: seed.key,
          id: seed.id || '',
          name: seed.name || '',
          section: seed.section || '',
          inRoster: Boolean(seed.inRoster),
          seenIn: new Set(),
          raws: new Set(),
        });
      }
      return rows.get(seed.key);
    };

    if (this.roster) {
      for (const student of this.roster.students) {
        ensure({
          key: student.idKey,
          id: student.id,
          name: student.name,
          section: student.section,
          inRoster: true,
        });
      }
    }

    for (const snap of this.snaps) {
      for (const record of snap.captured) {
        const key = record.idKey || `name:${nameKeyOf(record.name)}`;
        const row = ensure({
          key,
          id: record.id,
          name: record.name,
          section: record.section,
          inRoster: record.inRoster,
        });
        if (!row.name && record.name) row.name = record.name;
        if (!row.section && record.section) row.section = record.section;
        if (!row.id && record.id) row.id = record.id;
        row.seenIn.add(snap.index);
        record.raws.forEach(r => row.raws.add(r));
      }
    }

    const total = this.snapCount;

    return [...rows.values()]
      .map(row => {
        const present = row.seenIn.size;
        const percent = total > 0 ? Math.round((present / total) * 100) : 0;
        // Status is about attendance only. Whether someone is on the class
        // list is a separate fact, carried by `inRoster` and shown in the
        // Enrolment column, so a retake student who attended the whole class
        // reads as Present rather than being lumped in as "Unlisted".
        let status;
        if (present === 0) status = 'Absent';
        else if (percent >= this.threshold) status = 'Present';
        else status = 'Partial';

        return {
          ...row,
          raws: [...row.raws],
          seenIn: [...row.seenIn].sort((a, b) => a - b),
          presentCount: present,
          totalSnaps: total,
          percent,
          status,
        };
      })
      .sort(compareBySectionThenId(this.sectionOrder()));
  }
}

module.exports = { Session };
