<h1 align="center">zoom-attendance-bot</h1>

<p align="center">
  A headless command-line bot that joins a Zoom class, reads the participant
  list, and writes attendance to Excel with absentees marked against your own
  class list.
</p>

<p align="center">
  <img alt="Node 18 or newer" src="https://img.shields.io/badge/node-18%2B-339933?logo=nodedotjs&logoColor=white">
  <img alt="Built with Playwright" src="https://img.shields.io/badge/playwright-1.49-2EAD33?logo=playwright&logoColor=white">
  <img alt="Exports xlsx" src="https://img.shields.io/badge/output-xlsx%20%7C%20csv-217346?logo=microsoftexcel&logoColor=white">
  <img alt="Headless CLI with a TUI" src="https://img.shields.io/badge/runtime-headless%20CLI%20%2B%20TUI-111111?logo=windowsterminal&logoColor=white">
</p>

<p align="center">
  <img alt="Tests" src="https://img.shields.io/badge/tests-119%20passing-2EAD33">
  <img alt="Runtime dependencies" src="https://img.shields.io/badge/runtime%20deps-3-blue">
  <img alt="Platforms" src="https://img.shields.io/badge/platform-windows%20%7C%20macos%20%7C%20linux-lightgrey">
  <img alt="Reproducible builds" src="https://img.shields.io/badge/install-npm%20ci%20pinned-764abc">
  <img alt="MIT licensed" src="https://img.shields.io/badge/license-MIT-blue">
</p>

---

## What it does

You give it a Zoom link. It joins as a named participant, opens the
participants panel, reads every display name including the ones only rendered
while you scroll, and turns them into a spreadsheet.

Display names in a class are messy. These are all real examples, and all of
them resolve to a student ID, a section and a name:

| Zoom display name | ID | Section | Name |
| --- | --- | --- | --- |
| `Imam_3DM_C211064R` | C211064R | DM | from your class list |
| `C253061(3CM)` | C253061 | CM | from your class list |
| `Hasibul islam (C231024) 3cm` | C231024 | CM | from your class list |
| `Trishan Das C253093 CM` | C253093 | CM | from your class list |
| `3DM - C253145` | C253145 | DM | from your class list |

Take several snapshots during a class and the summary sheet shows how much of
the class each student was actually present for, not just whether their name
appeared once.

## The dashboard

Run in a terminal and the bot takes over the screen with a live dashboard:
present and absent per section, how full each section is, the snapshots so far
and a running activity log.

```
╭────────────────────────────────────────────────────────────────────────╮
│ zoom-attendance-bot  › CSE-3101                               22:37:05 │
╰────────────────────────────────────────────────────────────────────────╯

  ● In the meeting   as "Class Attendance"   elapsed 25:10

  SECTION      PRESENT  ABSENT   RATE
  CM                12      33   ████░░░░░░░░░░░░  27%
  DM                17      29   ██████░░░░░░░░░░  37%
  unassigned         2       -   not on the class list
  ────────────────────────────────────────────────────
  TOTAL             31      62  6 retake/recourse

  Snapshots  3   captured 31, 29, 31
  Workbook   exports/Attendance_CSE-3101_2026-11-27_2237.xlsx

╭─ activity ─────────────────────────────────────────────────────────────╮
│ 22:27:05  Snapshot 2 captured 29, down from 31. Run snap again.        │
│ 22:36:35  Snapshot 3 saved.                                            │
╰────────────────────────────────────────────────────────────────────────╯
  s snap   c count   d drop   l label   q quit
```

Single keypresses do the work: `s` snapshot, `c` headcount, `d` drop the last
snapshot, `l` rename the class, `r` redraw, `q` leave and save. The terminal is
handed back cleanly on exit, including after Ctrl+C or a crash.

It is drawn with no dependencies at all, repaints only the lines that changed,
and follows `NO_COLOR`. On a terminal without UTF-8 it falls back to ASCII
boxes. `--no-tui` gives the plain scrolling output instead, which is also what
you get when output is piped, in a scheduled run, or with `--quiet`.

## Sections

A section is its letter code: `AM`, `BM`, `CM`, `DM`. Any digit in front is the
**semester**, so `1DM`, `2DM` and `3DM` are all section `DM`. Configuring the
codes rather than `3DM` means your class list keeps working as students move up
a semester.

```
SECTIONS=AM,BM,CM,DM
```

Where a section comes from, in order:

1. **Your class list**, which is authoritative. It also supplies the student's
   full name, so a display name of just `C253016` still produces a named row.
2. **The display name**, for anyone not on the list.
3. Neither, and the student is left unassigned on their own sheet rather than
   being guessed at.

Most students do not put their section in their Zoom name at all, so the class
list is what makes this work.

### Retake and recourse students

Students sitting a course again are often not on the section lists, and their
IDs come from an older batch, sometimes with a trailing `R` such as `C211064R`.
They are marked `Retake or recourse` in the `Enrolment` column, and:

- if their display name gives a section, they are filed under it;
- if it does not, they go to the `No Section` sheet.

### Classes only some sections attend

A joint class for `CM` and `DM` would otherwise report every `AM` and `BM`
student as absent, burying the real absentees. Name the sections expected:

```bash
npm start -- --meeting <link> --only CM,DM
```

## Before you use it

This tool joins a meeting on your account and records the names of everyone
else in the room.

- Run it only in meetings you are entitled to attend.
- Tell the host it is running. It appears in the participant list under
  whatever `BOT_NAME` you set, and it is meant to be visible, not hidden.
- The output contains other students' names and ID numbers. `exports/` is
  excluded from git for that reason. Treat the files as you would a paper
  attendance sheet.
- Automated clients may be against your Zoom plan's terms or your
  institution's rules. That is on you to check.

If you host the meeting yourself, check whether your Zoom plan includes the
built-in participant report first. It records exact join and leave times from
the server and is more reliable than reading names off a screen.

## Requirements

- Node.js 18 or newer
- Google Chrome (recommended). Without it, Playwright's bundled Chromium is
  used instead.

## Setup

```bash
git clone <your-fork-url> zoom-attendance-bot
cd zoom-attendance-bot
npm ci
cp .env.example .env
```

Then sign in to Zoom once. This is the only step that opens a window:

```bash
npm run auth
```

A real Chrome window opens on the Zoom web client. Sign in, wait for the
dashboard, then close the window. The session is saved to
`auth/chrome_profile/` and reused from then on, so every later run is headless.

Signing in is optional if your classes let guests join, but hosts often
require an authenticated account.

## Usage

```bash
# Interactive: join, then type commands
npm start -- --meeting "https://us05web.zoom.us/j/12345678901?pwd=abc"

# Snapshot every 10 minutes for the whole class, unattended
npm start -- --meeting 12345678901 --passcode 123456 --interval 10 --label CSE-3101

# One snapshot and leave, for a scheduled task
npm start -- --meeting 12345678901 --once --label CSE-3101
```

A meeting ID with spaces or dashes works too: `--meeting "123 4567 8901"`.

No window appears at any point. If `--meeting` is left out and you are at a
terminal, it asks for the link instead.

### Commands while in the meeting

| Command | Effect |
| --- | --- |
| `snap` | Take a snapshot and save the workbook |
| `count` | Headcount only, nothing written to disk |
| `drop [n]` | Discard snapshot `n`, or the last one, and rewrite the workbook |
| `status` | Show the run so far |
| `label <name>` | Change the class label |
| `exit` | Leave the meeting and save |

These are the `--no-tui` commands; the dashboard binds the same actions to
single keys.

`Ctrl+C` saves what was captured and closes Chrome rather than leaving it
running.

### Options

| Option | Default | Purpose |
| --- | --- | --- |
| `--meeting <link\|id>` | asked for | Zoom link or 9 to 12 digit meeting ID |
| `--passcode <code>` | from the link | Needed only if the link has no `pwd=` |
| `--label <name>` | `Class` | Goes into the output filename |
| `--roster <file.csv>` | `data/students.csv` | Class list to mark absentees against |
| `--sections <list>` | `SECTIONS` | Section codes, e.g. `AM,BM,CM,DM` |
| `--only <list>` | all | Only these sections are expected in this meeting |
| `--ignore <list>` | `IGNORE_NAMES` | Names that are never students |
| `--split-files` | off | Also write one workbook per section |
| `--interval <minutes>` | off | Snapshot automatically every N minutes |
| `--once` | off | One snapshot, then leave |
| `--out <dir>` | `exports` | Output directory |
| `--name <display name>` | `BOT_NAME` | Name shown in the meeting |
| `--threshold <percent>` | `75` | Share of snapshots needed to count as present |
| `--video-warmup <sec>` | `4` | Hold the camera on this long after joining |
| `--no-video-warmup` | off | Never turn the camera on |
| `--fake-video <file>` | none | `.y4m` or `.mjpeg` clip for the fake camera |
| `--no-tui` | off | Plain scrolling output instead of the dashboard |
| `--headful` | off | Show the window, for debugging |
| `--csv` | off | Also write a flat CSV summary |
| `--quiet` | off | Warnings and errors only |

Anything set on the command line overrides `.env`.

## Your class list

Put your own class in `data/students.csv`. Copy
`data/students.example.csv` to start. This is the one file each student needs
to change to reuse the project:

```csv
id,name,section
C253002,Sultan Mahmud,AM
C253016,Md. Shadman Chowdhury Joy,BM
C253093,Trishan Das,CM
C241066,Atike Mahabub,DM
```

Use the section code without the semester digit, so the file survives into next
semester.

- Column names are flexible: `id`, `student id`, `roll` and `registration` are
  all recognised, as are `name` and `section`.
- Matching is done on the digits of the ID, so `253152` on your list matches a
  student who typed `C253152` in Zoom, and the other way round.
- A student whose display name has no ID at all is matched on their exact name.
- Bad rows (no ID, duplicate ID) are reported and skipped, not fatal.
- Without a class list the bot still runs. It lists who was present and makes
  no claim about who was absent.

## Output

One workbook per run, at
`exports/Attendance_<label>_<date>_<time>.xlsx`, rewritten after every
snapshot so an interrupted run still leaves a usable file.

**Summary** has one row per student: ID, name, section, a `Y` column per
snapshot, how many snapshots they appeared in, a presence percentage, and a
status.

| Status | Meaning |
| --- | --- |
| `Present` | Appeared in at least `--threshold` percent of snapshots |
| `Partial` | Appeared in some, but under the threshold |
| `Absent` | On your class list, never captured |

Status reports attendance only. Whether a student is on your class list is a
separate fact, shown in the `Enrolment` column as `Listed` or
`Retake or recourse`, so a retake student who attended the whole class reads
as `Present`.

**AM, BM, CM, DM** are the same students split one sheet per section, ready to
read, print or send on their own. Students with no section land on
**No Section**. `--split-files` writes each of these as its own workbook
instead.

**Snap 1, Snap 2, ...** are the individual snapshots, including anyone sitting
in the waiting room, flagged as such so they are not counted as attending.

**Run Info** records when the run started, which class list was used, and what
each snapshot captured, so a sheet can be explained weeks later.

## Camera behaviour

Zoom's web client expects a camera. The bot is launched with Chrome's fake
capture device, turns the camera on for a few seconds after joining, then
turns it off, which is what a person joining a class usually does.

With no `--fake-video` file, Chrome's built-in test pattern is used. Point
`--fake-video` at a `.y4m` or `.mjpeg` file to send something else, or use
`--no-video-warmup` to never turn the camera on.

This does not make the bot invisible or undetectable. It is listed in the
participant list like anyone else, and it should be.

## Reproducibility

The project is built so that the same input produces the same output on
another machine:

- **Pinned dependencies.** `package-lock.json` is committed. Use `npm ci`, not
  `npm install`, to get the exact versions that were tested. Only three
  runtime dependencies: `playwright`, `exceljs`, `dotenv`.
- **No hidden state.** Everything configurable lives in `.env` or on the
  command line. `.env.example` lists every setting with its default.
- **Deterministic parsing.** Turning a display name into an ID, section and
  name is pure string handling in `src/attendance/display-name.js`, with no network or
  clock involved. The test suite pins the real display-name formats this
  project has encountered, so a future change to the parser cannot silently
  break them.
- **Deterministic output.** Summary rows are sorted by student ID, snapshot
  rows by ID then name. The same snapshots always produce the same sheet.
- **Local timestamps.** Filenames and cells use your machine's local time with
  the UTC offset recorded in Run Info, so a 21:22 class is not filed as 15:22.
- **Self-describing runs.** The Run Info sheet records the class list used, the
  threshold, and the per-snapshot counts, so a result can be audited later.
- **Tests without a network.** `npm test` runs the whole logic layer, including
  argument parsing, the interactive commands, and writing and reading back a
  real workbook, with no Zoom connection and no dev dependencies. One suite per
  module, discovered automatically from `test/*.test.js`.

```bash
npm ci
npm test
```

## Project layout

Folders are named for what the code in them is responsible for: `meeting/` is
everything about driving a live Zoom meeting, `attendance/` is the domain logic
that turns names into attendance and knows nothing about browsers, `report/`
writes the output files, and `cli/` is the command-line surface. Entry points
live in `bin/` so it is obvious which files are meant to be run.

```
bin/
  attendance.js          Entry point for `npm start`
  signin.js              Entry point for `npm run auth`, the one-time sign-in

src/
  settings.js            Defaults, and .env loading

  meeting/               Being in a live Zoom meeting
    browser.js           Headless Chrome launch, with fallbacks
    frame.js             Page or #webclient iframe, whichever is live
    join.js              Link and ID parsing, joining, waiting room
    participants.js      Reads the virtualised participant list
    devices.js           Camera warm-up, microphone muting
    lifecycle.js         Notices the meeting ending or the bot being removed
    selectors.js         Every Zoom DOM selector, in one place

  attendance/            Turning display names into attendance
    display-name.js      One display name into ID, section and name
    sections.js          Section codes, and the semester digit in front
    class-list.js        students.csv loading, matching and narrowing
    session.js           Snapshot merging and presence percentages
    groups.js            "In the meeting" and "Waiting Room"

  report/                Output files
    excel.js             The workbook: Summary, snapshots, Run Info
    csv.js               The flat CSV summary

  cli/                   The command-line surface
    options.js           Argument parsing and the usage text
    commands.js          The interactive commands, as a table
    runner.js            Orchestrates one run start to finish
    prompt.js            readline wrapper

  tui/                   The dashboard, no dependencies
    app.js               Keys, timers and state, wired to the commands
    layout.js            State to lines; pure, so it is testable
    screen.js            Alternate buffer, and line-diffed repainting
    state.js             Per-section counts from a session
    text.js              Width and truncation that understand colour codes
    theme.js             Colours and box drawing, with plain fallbacks

  util/
    local-time.js        Local-time formatting
    log.js               Timestamped output, redirectable into the dashboard

test/
  run.js                 Discovers and runs every *.test.js
  harness.js             The assertion helper and stdout capture
  fixtures.js            Real display names, and a sample class list
  *.test.js              One suite per module, 119 assertions
```

## Troubleshooting

**A snapshot captured far fewer people than the last one.** The bot warns when
this happens. Run `snap` again, then `drop` the short one so it does not count
towards anyone's presence percentage. The participant list is virtualised, so
only rows in view exist in the page. Each snapshot now scrolls back to the top
before reading; if a count still looks short, compare it with the
`Zoom reports N` figure in the log.

A short snapshot left in place is not harmless: with four snapshots, one bad
read is enough to put a student who attended the whole class at 75 percent, and
two bad reads put them at 50 and therefore `Partial`. `drop` renumbers the
remaining snapshots and rewrites the workbook.

**`No usable browser could be launched`.** Install Google Chrome, or run
`npx playwright install chromium`.

**It never gets into the meeting.** A waiting room is probably enabled and the
host has to admit the bot. The default wait is three minutes, changed with
`JOIN_TIMEOUT_MS`.

**Nobody was captured at all.** A screenshot is written to
`exports/debug_<timestamp>.png` and the controls the bot could see are logged.
Zoom changes its markup from time to time; `src/meeting/selectors.js` is where
to add new ones.

**Students show up as `Retake or recourse`.** Their ID is not on
your class list. That is expected for retake and recourse students; for anyone
else, add them to `data/students.csv`.

**A whole section shows as absent.** Only some sections attended, so add
`--only` with the sections that were expected.

**Sections are blank.** Check `SECTIONS` in `.env` holds the letter codes
(`AM,BM,CM,DM`), not `3AM,3BM,3CM,3DM`. The digit is the semester, and sections
mostly come from your class list rather than from Zoom names anyway.

**Chrome will not sign in during `npm run auth`.** Set `CHROME_PATH` in `.env`
to the full path of `chrome.exe`.

## License

MIT. See `LICENSE`. Replace the copyright holder with your own name if you
fork it.
