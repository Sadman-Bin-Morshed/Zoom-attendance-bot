'use strict';

// Orchestrates one run: launch, join, settle the media, then either take a
// single snapshot, run on a timer, or hand over to the interactive commands.

const path = require('path');

const settings = require('../settings');
const { launchBrowserEngine } = require('../meeting/browser');
const { getZoomContext } = require('../meeting/frame');
const { joinMeeting } = require('../meeting/join');
const { scrapeParticipants } = require('../meeting/participants');
const { videoWarmup, ensureMuted } = require('../meeting/devices');
const { startMeetingMonitor } = require('../meeting/lifecycle');
const { loadRoster, restrictToSections } = require('../attendance/class-list');
const { Session } = require('../attendance/session');
const { writeSessionWorkbook, writeSectionWorkbooks, buildFilePath } = require('../report/excel');
const { writeSummaryCsv } = require('../report/csv');
const { localTimestamp } = require('../util/local-time');
const log = require('../util/log');
const { createPrompt, ask } = require('./prompt');
const { handleCommand, COMMAND_HINT } = require('./commands');
const { TuiApp } = require('../tui/app');

async function run(options) {
  const exportsDir = options.out ? path.resolve(options.out) : settings.EXPORTS_DIR;
  const rosterPath = options.roster ? path.resolve(options.roster) : settings.ROSTER_PATH;
  const botName = options.name || settings.BOT_NAME;
  const threshold = options.threshold === null ? settings.PRESENCE_THRESHOLD : options.threshold;
  const warmupSeconds =
    options.videoWarmup === null ? settings.VIDEO_WARMUP_SECONDS : options.videoWarmup;
  const fakeVideo = options.fakeVideo ? path.resolve(options.fakeVideo) : settings.FAKE_VIDEO_FILE;

  const interactive = Boolean(process.stdin.isTTY) && !options.once;
  // The dashboard needs a terminal it can take over. Anything else, including
  // a pipe, a scheduled run or --quiet, falls back to plain output.
  const useTui =
    interactive && Boolean(process.stdout.isTTY) && !options.noTui && !options.quiet;
  let rl = null;
  let tui = null;
  let tuiFinished = null;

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

  let roster = loadRoster(rosterPath);
  if (roster && options.only) {
    const full = roster.students.length;
    roster = restrictToSections(roster, options.only);
    log.ok(
      `Expecting only section(s) ${roster.restrictedTo.join(', ')}: ` +
        `${roster.students.length} of ${full} students.`
    );
  }
  if (roster) {
    log.ok(`Roster loaded: ${roster.students.length} students from ${roster.path}`);
    roster.problems.slice(0, 5).forEach(problem => log.warn(`Roster ${problem}`));
    if (roster.problems.length > 5) {
      log.warn(`Roster: ${roster.problems.length - 5} more problem row(s) skipped.`);
    }
  } else {
    log.warn(`No roster at ${rosterPath}. Absentees cannot be worked out; only attendees are listed.`);
  }

  const sections = options.sections === null ? settings.SECTIONS : options.sections;
  const ignoreNames = options.ignore === null ? settings.IGNORE_NAMES : options.ignore;

  const session = new Session({
    label: options.label,
    roster,
    botName,
    threshold,
    sections,
    ignoreNames,
  });

  if (session.sections.known.length > 0) {
    log.ok(`Sections: ${session.sections.known.join(', ')}`);
  } else {
    log.info('No sections configured; they will be guessed from display names. See --sections.');
  }
  if (session.ignoreNames.length > 0) {
    log.info(`Ignoring account(s): ${session.ignoreNames.join(', ')}`);
  }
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
    if (options.splitFiles) {
      const perSection = await writeSectionWorkbooks(session, { exportsDir });
      perSection.forEach(entry =>
        log.info(`${entry.section || 'No section'}: ${entry.count} student(s) -> ${entry.filePath}`)
      );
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
      if (ratio < settings.SNAP_DROP_WARNING_RATIO) {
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

    // Give the terminal back before anything else is printed, so the closing
    // summary is not written over the dashboard.
    if (tui) {
      tui.setPhase('leaving');
      tui.stop();
    }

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
          log.plain(`  Retake/recourse ${rows.filter(row => !row.inRoster).length}`);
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
    if (tuiFinished) tuiFinished();
  };

  process.once('SIGINT', () => {
    log.plain('');
    shutdown('Interrupted. Saving what was captured before closing Chrome.').then(() => process.exit(0));
  });
  process.once('SIGTERM', () => {
    shutdown('Terminated. Saving before closing Chrome.').then(() => process.exit(0));
  });

  try {
    const context = {
      session,
      roster,
      outputPath,
      queueSnap,
      saveWorkbook,
      shutdown,
      isShuttingDown: () => shuttingDown,
    };

    if (useTui) {
      tui = new TuiApp({
        session,
        botName,
        outputPath,
        handleCommand,
        context,
      });
      tui.start();
      tui.setPhase('joining');
    }

    await joinMeeting(engine.page, {
      url: meetingInput,
      meetingId: meetingInput,
      passcode,
      botName,
    });

    const ctx = await getZoomContext(engine.page);
    await ensureMuted(ctx);
    await videoWarmup(ctx, engine.page, warmupSeconds);

    if (tui) tui.setPhase('in-meeting');

    monitor = startMeetingMonitor(engine.page, {
      onEnded: reason => {
        if (tui) tui.setPhase('ended');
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

    if (tui) {
      // The dashboard drives itself from here; wait for it to shut down.
      await new Promise(resolve => {
        tuiFinished = resolve;
      });
      return;
    }

    rl = rl || createPrompt();
    log.plain('');
    log.plain(`  In the meeting as "${botName}" at ${localTimestamp()}`);
    log.plain(`  ${COMMAND_HINT}`);
    log.plain('');

    while (!shuttingDown) {
      const input = await ask(rl, 'command > ');
      await handleCommand(input, context);
    }
  } catch (error) {
    if (tui) tui.stop();
    log.error(error.message);
    await shutdown(null, { finalSnap: session.snapCount > 0 });
    process.exitCode = 1;
  }
}

module.exports = { run };
