'use strict';

const log = require('../util/log');
const { localTimestamp } = require('../util/local-time');
const { USAGE } = require('./options');

// The interactive commands, as a table rather than a switch, so the help text
// and the prompt hint are generated from the same place the commands are
// defined and cannot drift apart.
//
// Each handler takes the run context and the text typed after the command.
// The context is injected so these can be exercised in tests without a
// browser or a meeting.

const COMMANDS = {
  snap: {
    aliases: ['take', 'attendance'],
    summary: 'Take a snapshot and save the workbook',
    async run(context) {
      await context.queueSnap();
    },
  },

  count: {
    aliases: [],
    summary: 'Headcount only, nothing written to disk',
    async run(context) {
      await context.queueSnap({ save: false });
      const snap = context.session.lastSnap;
      if (!snap) return;
      // A headcount must not land in the saved snapshot grid.
      context.session.dropSnap(snap.index);
      log.ok(`Headcount: ${snap.captured.length} in the meeting, ${snap.waiting.length} waiting.`);
    },
  },

  drop: {
    aliases: [],
    summary: 'Discard snapshot n, or the last one, and resave',
    async run(context, argument) {
      const { session } = context;

      if (session.snapCount === 0) {
        log.warn('No snapshots to drop.');
        return;
      }

      const which = argument ? Number(argument) : session.snapCount;
      if (!Number.isInteger(which) || which < 1 || which > session.snapCount) {
        log.warn(`Give a snapshot number between 1 and ${session.snapCount}.`);
        return;
      }

      const removed = session.dropSnap(which);
      if (!removed) {
        log.warn('That snapshot could not be dropped.');
        return;
      }

      log.ok(`Dropped snapshot ${which} (${removed.captured.length} captured).`);
      if (session.snapCount === 0) {
        log.info('No snapshots left, so the workbook was not rewritten.');
        return;
      }
      const { filePath } = await context.saveWorkbook();
      log.ok(`Workbook rewritten with ${session.snapCount} snapshot(s): ${filePath}`);
    },
  },

  status: {
    aliases: [],
    summary: 'Show the run so far',
    async run(context) {
      const { session, roster, outputPath } = context;
      log.plain('');
      log.plain(`  Label          ${session.label}`);
      log.plain(`  Started        ${localTimestamp(session.startedAt)}`);
      log.plain(`  Snapshots      ${session.snapCount}`);
      log.plain(`  Captured       ${session.snaps.map(each => each.captured.length).join(', ') || 'none'}`);
      log.plain(`  Roster         ${roster ? `${roster.students.length} students` : 'none'}`);
      log.plain(`  Workbook       ${outputPath}`);
      log.plain('');
    },
  },

  label: {
    aliases: [],
    summary: 'Change the class label',
    async run(context, argument) {
      if (!argument) {
        log.warn('Usage: label <class name>');
        return;
      }
      context.session.label = argument;
      log.ok(`Class label is now "${argument}". The existing workbook keeps its filename.`);
    },
  },

  help: {
    aliases: ['?'],
    summary: 'Show the full option list',
    async run() {
      process.stdout.write(`${USAGE}\n`);
    },
  },

  exit: {
    aliases: ['quit', 'leave'],
    summary: 'Leave the meeting and save',
    async run(context) {
      await context.shutdown('Leaving the meeting.', { finalSnap: false });
    },
  },
};

function resolveCommand(name) {
  if (COMMANDS[name]) return COMMANDS[name];
  return Object.values(COMMANDS).find(command => command.aliases.includes(name)) || null;
}

const COMMAND_HINT = Object.keys(COMMANDS)
  .map(name => (name === 'drop' ? 'drop [n]' : name === 'label' ? 'label <name>' : name))
  .join(' | ');

/**
 * Runs one line of input. Unknown and empty input is reported, never thrown,
 * so a typo cannot end a run that is midway through a class.
 */
async function handleCommand(input, context) {
  const [name = '', ...rest] = String(input || '').trim().split(/\s+/);
  const argument = rest.join(' ');

  if (!name) return { command: null, ran: false };

  const command = resolveCommand(name.toLowerCase());
  if (!command) {
    log.warn(`Unknown command "${name}". Try: ${COMMAND_HINT}`);
    return { command: null, ran: false };
  }

  try {
    await command.run(context, argument);
  } catch (error) {
    log.error(`Command "${name}" failed: ${error.message}`);
    return { command: name.toLowerCase(), ran: false };
  }
  return { command: name.toLowerCase(), ran: true };
}

module.exports = { handleCommand, COMMANDS, COMMAND_HINT };
