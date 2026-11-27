'use strict';

// Terminal control and flicker-free painting.
//
// The dashboard redraws once a second for the clock, so repainting the whole
// screen every time would flicker. Instead each frame is compared with the
// last one and only the lines that actually changed are rewritten.

const ALT_BUFFER_ON = '\x1b[?1049h';
const ALT_BUFFER_OFF = '\x1b[?1049l';
const HIDE_CURSOR = '\x1b[?25l';
const SHOW_CURSOR = '\x1b[?25h';
const CLEAR = '\x1b[2J';
const HOME = '\x1b[H';
const CLEAR_LINE = '\x1b[2K';

class Screen {
  constructor(stream = process.stdout) {
    this.stream = stream;
    this.previous = [];
    this.started = false;
  }

  get width() {
    return this.stream.columns || 80;
  }

  get height() {
    return this.stream.rows || 24;
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.previous = [];
    this.stream.write(ALT_BUFFER_ON + HIDE_CURSOR + CLEAR + HOME);
  }

  /** Always safe to call, including from an exit handler or a crash. */
  stop() {
    if (!this.started) return;
    this.started = false;
    this.previous = [];
    this.stream.write(SHOW_CURSOR + ALT_BUFFER_OFF);
  }

  /** Forces the next render to repaint every line, after a resize. */
  invalidate() {
    this.previous = [];
    if (this.started) this.stream.write(CLEAR);
  }

  render(lines) {
    if (!this.started) return;

    let out = '';
    const height = Math.min(lines.length, this.height);

    for (let row = 0; row < height; row += 1) {
      if (this.previous[row] === lines[row]) continue;
      out += `\x1b[${row + 1};1H${CLEAR_LINE}${lines[row]}`;
    }

    // Wipe any lines left over from a taller previous frame.
    for (let row = height; row < this.previous.length; row += 1) {
      out += `\x1b[${row + 1};1H${CLEAR_LINE}`;
    }

    if (out) this.stream.write(out);
    this.previous = lines.slice(0, height);
  }
}

module.exports = { Screen };
