'use strict';

const { parseParticipant, isSelf, nameKeyOf } = require('./parser');
const { matchStudent } = require('./roster');

const IN_MEETING = 'In the meeting';
const WAITING_ROOM = 'Waiting Room';

/**
 * Holds every snapshot taken during one run and works out, per student, how
 * many snapshots they appeared in.
 */
class Session {
  constructor({ label = 'Class', roster = null, botName = '', threshold = 75 } = {}) {
    this.label = label;
    this.roster = roster;
    this.botName = botName;
    this.threshold = threshold;
    this.startedAt = new Date();
    this.snaps = [];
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

    for (const entry of entries) {
      const raw = typeof entry === 'string' ? entry : entry.raw;
      const group = (typeof entry === 'object' && entry.group) || IN_MEETING;
      if (!raw || !String(raw).trim()) continue;

      if (isSelf(raw, this.botName)) {
        selfDropped += 1;
        continue;
      }

      const parsed = parseParticipant(raw);
      const student = matchStudent(this.roster, parsed);

      const record = {
        id: student ? student.id : parsed.id,
        idKey: student ? student.idKey : parsed.idKey,
        // A display name of just "C253016 , 3B" leaves no name behind, so the
        // roster supplies it.
        name: parsed.name || (student ? student.name : ''),
        section: parsed.section || (student ? student.section : ''),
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
        let status;
        if (present === 0) status = 'Absent';
        else if (percent >= this.threshold) status = 'Present';
        else status = 'Partial';
        if (!row.inRoster && this.roster) status = present > 0 ? 'Unlisted' : 'Absent';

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
      .sort((a, b) => {
        if (a.status === 'Unlisted' && b.status !== 'Unlisted') return 1;
        if (b.status === 'Unlisted' && a.status !== 'Unlisted') return -1;
        if (a.id && b.id) return a.id.localeCompare(b.id, undefined, { numeric: true });
        if (a.id) return -1;
        if (b.id) return 1;
        return String(a.name).localeCompare(String(b.name));
      });
  }
}

module.exports = { Session, IN_MEETING, WAITING_ROOM };
