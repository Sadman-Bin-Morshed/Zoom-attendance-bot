#!/usr/bin/env node
'use strict';

const readline = require('readline');
const fs = require('fs');
const path = require('path');

const constants = require('./config/constants');
const { launchBrowserEngine } = require('./browser/engine');
const { getZoomContext } = require('./browser/zoomContext');
const { joinMeeting } = require('./zoom/navigator');
const { scrapeParticipants } = require('./zoom/scraper');
const { videoWarmup, ensureMuted } = require('./zoom/media');
const { startMeetingMonitor } = require('./zoom/monitor');
const { loadRoster } = require('./services/roster');
const { Session } = require('./services/session');
const { writeSessionWorkbook, writeSummaryCsv, buildFilePath } = require('./services/workbook');
const { localTimestamp } = require('./services/clock');
const log = require('./services/logger');

const USAGE = `
zoom-attendance-bot - headless Zoom roster capture

Usage
  npm start -- --meeting <link|id> [options]
  node src/cli.js --meeting <link|id> [options]

Options
  --meeting <link|id>    Zoom join link, or a 9-12 digit meeting ID
  --passcode <code>      Meeting passcode (not needed if the link contains pwd=)
  --label <name>         Class label used in the output filename (default: Class)
  --roster <file.csv>    Class list to mark absentees against (default: data/students.csv)
  --interval <minutes>   Take a snapshot automatically every N minutes
  --once                 Take one snapshot, save, then leave
  --out <dir>            Output directory (default: exports)
  --name <display name>  Name the bot shows in the meeting
  --threshold <percent>  Snapshot share needed to count as Present (default: 75)
  --video-warmup <sec>   Seconds to hold the camera on after joining (default: 4)
  --no-video-warmup      Never turn the camera on
  --fake-video <file>    .y4m or .mjpeg clip to feed Chrome's fake camera
  --headful              Show the browser window (for debugging and first login)
  --csv                  Also write a flat CSV summary
  --quiet                Only print warnings and errors
  --help                 Show this message

Interactive commands once in the meeting
  snap      Take a snapshot and save the workbook
  count     Headcount only, nothing written to disk
  drop [n]  Discard snapshot n, or the last one, and resave
  status    Show the run so far
  label <n> Change the class label
  exit      Leave the meeting and save
`;

// Number() turns a bad value into NaN, which is falsy, so a typo like
// "--interval abc" would otherwise be accepted and then silently ignored.
function numeric(flag, value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Option ${flag} needs a number, got "${value}".`);
  }
  return parsed;
}

function parseArgs(argv) {
  const options = {
    meeting: null,
    passcode: '',
    label: 'Class',
    roster: null,
    interval: 0,
    once: false,
    out: null,
    name: null,
    threshold: null,
    videoWarmup: null,
    fakeVideo: null,
    headful: false,
    csv: false,
    quiet: false,
    help: false,
  };

  const needsValue = new Set([
    '--meeting', '--passcode', '--label', '--roster', '--interval',
    '--out', '--name', '--threshold', '--video-warmup', '--fake-video',
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (needsValue.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`Option ${arg} needs a value.`);
      }
      i += 1;
      switch (arg) {
        case '--meeting': options.meeting = value; break;
        case '--passcode': options.passcode = value; break;
        case '--label': options.label = value; break;
        case '--roster': options.roster = value; break;
        case '--interval': options.interval = numeric(arg, value); break;
        case '--out': options.out = value; break;
        case '--name': options.name = value; break;
        case '--threshold': options.threshold = numeric(arg, value); break;
        case '--video-warmup': options.videoWarmup = numeric(arg, value); break;
        case '--fake-video': options.fakeVideo = value; break;
        default: break;
      }
      continue;
    }

    switch (arg) {
      case '--once': options.once = true; break;
      case '--no-video-warmup': options.videoWarmup = 0; break;
      case '--headful': options.headful = true; break;
      case '--csv': options.csv = true; break;
      case '--quiet': options.quiet = true; break;
      case '--help':
      case '-h': options.help = true; break;
      default:
        if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`);
        if (!options.meeting) options.meeting = arg;
        break;
    }
  }

  if (options.interval !== 0 && options.interval <= 0) {
    throw new Error('--interval must be a positive number of minutes.');
  }
  if (options.threshold !== null && (options.threshold < 0 || options.threshold > 100)) {
    throw new Error('--threshold must be a percentage between 0 and 100.');
  }
  if (options.videoWarmup !== null && options.videoWarmup < 0) {
    throw new Error('--video-warmup must be 0 or more seconds.');
  }

  return options;
}

function createPrompt() {
  return readline.createInterface({ input: process.stdin, output: process.stdout });
}

function ask(rl, question) {
  return new Promise(resolve => rl.question(question, answer => resolve(answer)));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  log.setQuiet(options.quiet);

  const exportsDir = options.out ? path.resolve(options.out) : constants.EXPORTS_DIR;
  const rosterPath = options.roster ? path.resolve(options.roster) : constants.ROSTER_PATH;
  const botName = options.name || constants.BOT_NAME;
  const threshold = options.threshold === null ? constants.PRESENCE_THRESHOLD : options.threshold;
  const warmupSeconds =
    options.videoWarmup === null ? constants.VIDEO_WARMUP_SECONDS : options.videoWarmup;
  const fakeVideo = options.fakeVideo ? path.resolve(options.fakeVideo) : constants.FAKE_VIDEO_FILE;

  const interactive = Boolean(process.stdin.isTTY) && !options.once;
  let rl = null;

  let meetingInput = options.meeting;
  let passcode = options.passcode;

  if (!meetingInput) {
    if (!process.stdin.isTTY) {
      throw new Error('No --meeting given and no terminal to ask on. See --help.');
    }
    rl = createPrompt();
    meetingInput = (await ask(rl, 'Zoom meeting link or ID: ')).trim();
    if (!/pwd=/i.test(meetingInput)) {
      passcode = (await ask(rl, 'Passcode (blank if none): ')).trim();
    }
  }

  const roster = loadRoster(rosterPath);
  if (roster) {
    log.ok(`Roster loaded: ${roster.students.length} students from ${roster.path}`);
    roster.problems.slice(0, 5).forEach(problem => log.warn(`Roster ${problem}`));
    if (roster.problems.length > 5) {
      log.warn(`Roster: ${roster.problems.length - 5} more problem row(s) skipped.`);
    }
  } else {
    log.warn(`No roster at ${rosterPath}. Absentees cannot be worked out; only attendees are listed.`);
  }

  const session = new Session({ label: options.label, roster, botName, threshold });
  const outputPath = buildFilePath({ exportsDir, label: session.label, startedAt: session.startedAt });

  const engine = await launchBrowserEngine({ headless: !options.headful, fakeVideoFile: fakeVideo });

  let shuttingDown = false;
  let monitor = null;
  let autoTimer = null;
  let snapInFlight = Promise.resolve();

  const saveWorkbook = async () => {
    const { filePath, rows } = await writeSessionWorkbook(session, { exportsDir, filePath: outputPath });
    if (options.csv) {
      const csvPath = writeSummaryCsv(session, rows, { exportsDir });
      log.info(`CSV summary: ${csvPath}`);
    }
    return { filePath, rows };
  };

  const takeSnap = async ({ save = true } = {}) => {
    const previous = session.lastSnap;
    const result = await scrapeParticipants(engine.page);
    const snap = session.addSnap(result);

    if (snap.selfDropped) {
      log.info(`Excluded the bot's own entry from the roster (${snap.selfDropped} row).`);
    }
    if (snap.duplicatesMerged) {
      log.info(`Merged ${snap.duplicatesMerged} duplicate device(s) into existing students.`);
    }

    // A snapshot far smaller than the last one almost always means the roster
    // list was not fully read, which is worth flagging rather than silently
    // writing a short attendance sheet.
    if (previous && previous.captured.length > 0) {
      const ratio = snap.captured.length / previous.captured.length;
      if (ratio < constants.SNAP_DROP_WARNING_RATIO) {
        log.warn(
          `Snapshot ${snap.index} captured ${snap.captured.length}, down from ${previous.captured.length}. ` +
            'Run "snap" again to confirm before trusting this one.'
        );
      }
    }
    if (snap.expected && snap.captured.length + snap.waiting.length < snap.expected - 1) {
      log.warn(
        `Zoom reports ${snap.expected} participants but ${snap.captured.length + snap.waiting.length} were read.`
      );
    }

    if (save) {
      const { filePath } = await saveWorkbook();
      log.ok(`Snapshot ${snap.index} saved. Workbook: ${filePath}`);
      if (roster) {
        log.info(
          `Present ${snap.captured.filter(r => r.inRoster).length}, ` +
            `absent ${snap.absent.length}, not on roster ${snap.unlisted.length}.`
        );
      }
    }
    return snap;
  };

  const queueSnap = opts => {
    snapInFlight = snapInFlight.then(() => takeSnap(opts)).catch(error => {
      log.error(`Snapshot failed: ${error.message}`);
    });
    return snapInFlight;
  };

  const shutdown = async (reason, { finalSnap = true } = {}) => {
    if (shuttingDown) return;
    shuttingDown = true;

    if (reason) log.step(reason);
    if (autoTimer) clearInterval(autoTimer);
    if (monitor) monitor.stop();

    try {
      await snapInFlight;
      if (finalSnap && session.snapCount === 0) {
        log.info('No snapshot was taken yet; taking one before leaving.');
        await takeSnap({ save: false });
      }
      if (session.snapCount > 0) {
        const { filePath, rows } = await saveWorkbook();
        log.ok(`Workbook written: ${filePath}`);
        if (roster) {
          log.plain('');
          log.plain(`  Snapshots      ${session.snapCount}`);
          log.plain(`  Present        ${rows.filter(r => r.status === 'Present').length}`);
          log.plain(`  Partial        ${rows.filter(r => r.status === 'Partial').length}`);
          log.plain(`  Absent         ${rows.filter(r => r.status === 'Absent').length}`);
          log.plain(`  Not on roster  ${rows.filter(r => r.status === 'Unlisted').length}`);
          log.plain('');
        }
      } else {
        log.warn('Nothing captured, so no workbook was written.');
      }
    } catch (error) {
      log.error(`While saving: ${error.message}`);
    }

    try {
      await engine.close();
    } catch (_) {
      // Already closed.
    }
    if (rl) rl.close();
  };

  process.once('SIGINT', () => {
    log.plain('');
    shutdown('Interrupted. Saving what was captured before closing Chrome.').then(() => process.exit(0));
  });
  process.once('SIGTERM', () => {
    shutdown('Terminated. Saving before closing Chrome.').then(() => process.exit(0));
  });

  try {
    await joinMeeting(engine.page, {
      url: meetingInput,
      meetingId: meetingInput,
      passcode,
      botName,
    });

    const ctx = await getZoomContext(engine.page);
    await ensureMuted(ctx);
    await videoWarmup(ctx, engine.page, warmupSeconds);

    monitor = startMeetingMonitor(engine.page, {
      onEnded: reason => {
        shutdown(reason).then(() => process.exit(0));
      },
    });

    if (options.interval > 0) {
      log.ok(`Automatic snapshots every ${options.interval} minute(s).`);
      autoTimer = setInterval(() => queueSnap(), options.interval * 60 * 1000);
    }

    if (options.once) {
      await queueSnap();
      await shutdown('Single snapshot taken.', { finalSnap: false });
      return;
    }

    if (!interactive) {
      log.ok('Running without a terminal. Snapshots continue until the meeting ends.');
      if (options.interval <= 0) {
        log.warn('No --interval set, so nothing will be captured. Add --interval or --once.');
      }
      await new Promise(() => {});
      return;
    }

    rl = rl || createPrompt();
    log.plain('');
    log.plain(`  In the meeting as "${botName}" at ${localTimestamp()}`);
    log.plain('  snap | count | drop [n] | status | label <name> | exit');
    log.plain('');

    while (!shuttingDown) {
      const raw = (await ask(rl, 'command > ')).trim();
      const [command, ...rest] = raw.split(/\s+/);
      const argument = rest.join(' ');

      switch ((command || '').toLowerCase()) {
        case '':
          break;
        case 'snap':
        case 'take':
        case 'attendance':
          await queueSnap();
          break;
        case 'count': {
          await queueSnap({ save: false });
          const snap = session.lastSnap;
          if (snap) {
            // A headcount should not pollute the saved snapshot grid.
            session.snaps.pop();
            log.ok(`Headcount: ${snap.captured.length} in the meeting, ${snap.waiting.length} waiting.`);
          }
          break;
        }
        case 'drop': {
          if (session.snapCount === 0) {
            log.warn('No snapshots to drop.');
            break;
          }
          const which = argument ? Number(argument) : session.snapCount;
          if (!Number.isInteger(which) || which < 1 || which > session.snapCount) {
            log.warn(`Give a snapshot number between 1 and ${session.snapCount}.`);
            break;
          }
          const removed = session.dropSnap(which);
          if (!removed) {
            log.warn('That snapshot could not be dropped.');
            break;
          }
          log.ok(`Dropped snapshot ${which} (${removed.captured.length} captured).`);
          if (session.snapCount > 0) {
            const { filePath } = await saveWorkbook();
            log.ok(`Workbook rewritten with ${session.snapCount} snapshot(s): ${filePath}`);
          } else {
            log.info('No snapshots left, so the workbook was not rewritten.');
          }
          break;
        }
        case 'status':
          log.plain('');
          log.plain(`  Label          ${session.label}`);
          log.plain(`  Started        ${localTimestamp(session.startedAt)}`);
          log.plain(`  Snapshots      ${session.snapCount}`);
          log.plain(`  Captured       ${session.snaps.map(each => each.captured.length).join(', ') || 'none'}`);
          log.plain(`  Roster         ${roster ? `${roster.students.length} students` : 'none'}`);
          log.plain(`  Workbook       ${outputPath}`);
          log.plain('');
          break;
        case 'label':
          if (!argument) {
            log.warn('Usage: label <class name>');
          } else {
            session.label = argument;
            log.ok(`Class label is now "${session.label}". The existing workbook keeps its filename.`);
          }
          break;
        case 'help':
          process.stdout.write(`${USAGE}\n`);
          break;
        case 'exit':
        case 'quit':
        case 'leave':
          await shutdown('Leaving the meeting.', { finalSnap: false });
          break;
        default:
          log.warn(`Unknown command "${command}". Try snap, count, drop, status, label, exit.`);
          break;
      }
    }
  } catch (error) {
    log.error(error.message);
    await shutdown(null, { finalSnap: session.snapCount > 0 });
    process.exitCode = 1;
  }
}

main()
  .then(() => {
    if (process.exitCode === undefined) process.exit(0);
    process.exit(process.exitCode);
  })
  .catch(error => {
    log.error(error.message);
    process.exit(1);
  });
