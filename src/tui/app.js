'use strict';

const readline = require('readline');

const { Screen } = require('./screen');
const { createTheme } = require('./theme');
const { buildFrame } = require('./layout');
const { sectionRows, retakeCount, snapshotCounts } = require('./state');
const { localClockTime } = require('../util/local-time');
const log = require('../util/log');

const TICK_MS = 1000;
const MAX_LOG = 200;

const KEYS = [
  { key: 's', label: 'snap', command: 'snap' },
  { key: 'c', label: 'count', command: 'count' },
  { key: 'd', label: 'drop', command: 'drop' },
  { key: 'l', label: 'label', prompt: 'label' },
  { key: 'q', label: 'quit', command: 'exit' },
];

/**
 * The full-screen dashboard.
 *
 * It owns the terminal while running: alternate screen buffer, hidden cursor,
 * raw-mode keys. Everything it can do is also reachable through the plain
 * command loop, so --no-tui loses no functionality.
 */
class TuiApp {
  constructor({
    session,
    botName,
    outputPath,
    handleCommand,
    context,
    input = process.stdin,
    output = process.stdout,
    theme = null,
  }) {
    this.session = session;
    this.botName = botName;
    this.outputPath = outputPath;
    this.handleCommand = handleCommand;
    this.context = context;
    this.input = input;
    this.output = output;

    this.screen = new Screen(output);
    this.theme = theme || createTheme({ color: output.isTTY });
    this.phase = 'starting';
    this.message = '';
    this.mode = 'normal';
    this.promptValue = '';
    this.promptLabel = '';
    this.logLines = [];
    this.busy = false;
    this.stopped = false;
    this.startedAt = session ? session.startedAt : new Date();

    this.onKeypress = this.onKeypress.bind(this);
    this.onResize = this.onResize.bind(this);
  }

  start() {
    this.screen.start();

    log.setSink(entry => this.pushLog(entry));

    readline.emitKeypressEvents(this.input);
    if (this.input.isTTY) this.input.setRawMode(true);
    this.input.resume();
    this.input.on('keypress', this.onKeypress);
    this.output.on('resize', this.onResize);

    this.timer = setInterval(() => this.render(), TICK_MS);
    if (this.timer.unref) this.timer.unref();

    this.render();
  }

  /** Safe to call more than once, and from an error path. */
  stop() {
    if (this.stopped) return;
    this.stopped = true;

    clearInterval(this.timer);
    log.setSink(null);
    this.input.removeListener('keypress', this.onKeypress);
    this.output.removeListener('resize', this.onResize);
    if (this.input.isTTY) this.input.setRawMode(false);
    this.input.pause();
    this.screen.stop();
  }

  setPhase(phase) {
    this.phase = phase;
    this.render();
  }

  notify(message) {
    this.message = message;
    this.render();
  }

  pushLog(entry) {
    this.logLines.push({
      time: entry.time || localClockTime(),
      level: entry.level || 'info',
      text: entry.text,
    });
    if (this.logLines.length > MAX_LOG) this.logLines = this.logLines.slice(-MAX_LOG);
    this.render();
  }

  onResize() {
    this.screen.invalidate();
    this.render();
  }

  async onKeypress(chunk, key = {}) {
    if (this.stopped) return;

    if (this.mode === 'prompt') {
      await this.handlePromptKey(chunk, key);
      return;
    }

    if (key.ctrl && key.name === 'c') {
      await this.runCommand('exit');
      return;
    }
    if (key.name === 'r') {
      this.screen.invalidate();
      this.render();
      return;
    }

    const binding = KEYS.find(entry => entry.key === (chunk || '').toLowerCase());
    if (!binding) return;

    if (binding.prompt) {
      this.mode = 'prompt';
      this.promptLabel = binding.prompt;
      this.promptValue = '';
      this.message = '';
      this.render();
      return;
    }

    await this.runCommand(binding.command);
  }

  async handlePromptKey(chunk, key) {
    if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
      this.mode = 'normal';
      this.promptValue = '';
      this.render();
      return;
    }
    if (key.name === 'return' || key.name === 'enter') {
      const value = this.promptValue.trim();
      this.mode = 'normal';
      this.promptValue = '';
      if (value) await this.runCommand(`${this.promptLabel} ${value}`);
      else this.render();
      return;
    }
    if (key.name === 'backspace') {
      this.promptValue = this.promptValue.slice(0, -1);
      this.render();
      return;
    }
    if (chunk && !key.ctrl && !key.meta && chunk >= ' ') {
      this.promptValue += chunk;
      this.render();
    }
  }

  async runCommand(input) {
    if (this.busy) {
      this.notify('Still working on the last command.');
      return;
    }
    this.busy = true;
    const previousPhase = this.phase;
    this.message = '';
    if (input === 'snap' || input === 'count') this.setPhase('working');

    try {
      await this.handleCommand(input, this.context);
    } catch (error) {
      this.pushLog({ level: 'error', text: error.message });
    } finally {
      this.busy = false;
      if (this.phase === 'working') this.phase = previousPhase;
      this.render();
    }
  }

  render() {
    if (this.stopped || !this.screen.started) return;

    this.screen.render(
      buildFrame({
        theme: this.theme,
        width: this.screen.width,
        height: this.screen.height,
        label: this.session ? this.session.label : '',
        botName: this.botName,
        phase: this.busy ? 'working' : this.phase,
        startedAt: this.startedAt,
        now: new Date(),
        sections: sectionRows(this.session),
        retake: retakeCount(this.session),
        snaps: snapshotCounts(this.session),
        workbook: this.outputPath,
        log: this.logLines,
        mode: this.mode,
        promptLabel: this.promptLabel,
        promptValue: this.promptValue,
        message: this.message,
        keys: KEYS,
      })
    );
  }
}

module.exports = { TuiApp, KEYS };
