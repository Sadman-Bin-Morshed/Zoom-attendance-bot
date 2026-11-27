'use strict';

// Turns a Session into the numbers the dashboard shows. Pure, so the counts
// can be tested without drawing anything.

/**
 * Per-section present and absent counts.
 *
 * `absent` is null for a group with nobody on the class list, such as
 * unassigned retake students: they were never expected, so an attendance rate
 * for them would be meaningless.
 */
function sectionRows(session) {
  if (!session || session.snapCount === 0) return [];

  const rows = session.summary();
  const groups = new Map();

  const ensure = key => {
    if (!groups.has(key)) groups.set(key, { name: key, present: 0, absent: 0, listed: 0 });
    return groups.get(key);
  };

  for (const row of rows) {
    const group = ensure(row.section || '');
    if (row.inRoster) group.listed += 1;
    if (row.presentCount > 0) group.present += 1;
    else if (row.inRoster) group.absent += 1;
  }

  const order = [...session.sectionOrder(), ''];
  const seen = new Set();
  const ordered = [];

  for (const name of order) {
    if (!groups.has(name) || seen.has(name)) continue;
    seen.add(name);
    const group = groups.get(name);
    ordered.push({
      name: group.name,
      present: group.present,
      absent: group.listed === 0 ? null : group.absent,
    });
  }

  return ordered;
}

function retakeCount(session) {
  if (!session || session.snapCount === 0) return 0;
  return session.summary().filter(row => !row.inRoster && row.presentCount > 0).length;
}

function snapshotCounts(session) {
  return session ? session.snaps.map(snap => snap.captured.length) : [];
}

module.exports = { sectionRows, retakeCount, snapshotCounts };
