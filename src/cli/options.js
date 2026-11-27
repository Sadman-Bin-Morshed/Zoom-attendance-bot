'use strict';

// Command-line parsing, kept apart from the run itself so it can be tested
// without launching a browser.

const USAGE = `
zoom-attendance-bot - headless Zoom roster capture

Usage
  npm start -- --meeting <link|id> [options]
  node bin/attendance.js --meeting <link|id> [options]

Options
  --meeting <link|id>    Zoom join link, or a 9-12 digit meeting ID
  --passcode <code>      Meeting passcode (not needed if the link contains pwd=)
  --label <name>         Class label used in the output filename (default: Class)
  --roster <file.csv>    Class list to mark absentees against (default: data/students.csv)
  --sections <list>      Known section codes, e.g. AM,BM,CM,DM
  --only <list>          Only these sections are expected in this meeting
  --ignore <list>        Names that are never students, e.g. a host account
  --split-files          Also write one workbook per section
  --interval <minutes>   Take a snapshot automatically every N minutes
  --once                 Take one snapshot, save, then leave
  --out <dir>            Output directory (default: exports)
  --name <display name>  Name the bot shows in the meeting
  --threshold <percent>  Snapshot share needed to count as Present (default: 75)
  --video-warmup <sec>   Seconds to hold the camera on after joining (default: 4)
  --no-video-warmup      Never turn the camera on
  --fake-video <file>    .y4m or .mjpeg clip to feed Chrome's fake camera
  --no-tui               Plain scrolling output instead of the dashboard
  --headful              Show the browser window (for debugging and first login)
  --csv                  Also write a flat CSV summary
  --quiet                Only print warnings and errors
  --help                 Show this message

Dashboard keys (the default when run in a terminal)
  s snap    c count    d drop    l label    r redraw    q quit

Interactive commands with --no-tui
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
    sections: null,
    only: null,
    ignore: null,
    splitFiles: false,
    interval: 0,
    once: false,
    out: null,
    name: null,
    threshold: null,
    videoWarmup: null,
    fakeVideo: null,
    headful: false,
    noTui: false,
    csv: false,
    quiet: false,
    help: false,
  };

  const needsValue = new Set([
    '--meeting', '--passcode', '--label', '--roster', '--sections', '--only', '--ignore', '--interval',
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
        case '--sections': options.sections = value; break;
        case '--only': options.only = value; break;
        case '--ignore': options.ignore = value; break;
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
      case '--split-files': options.splitFiles = true; break;
      case '--no-video-warmup': options.videoWarmup = 0; break;
      case '--no-tui': options.noTui = true; break;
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

module.exports = { parseArgs, USAGE };
