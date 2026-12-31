/** Seconds of sound the speakers must be behind the clock on the wall before anything is dropped. */
const WINDOW_MS = 500;
/** Below this share of real time, sound is breaking up. */
const KEEPING_UP = 0.94;
/** Never fewer than this: enough for a full beat. */
const LEAST = 40;
const PLENTY = 2000;
const CALM_WINDOWS = 12;

/**
 * Keeps a loop that is too heavy for the device playing in time. When sound falls behind the
 * wall clock, new notes are skipped until it keeps up. A device that copes is never touched.
 */
export class Budget {
  /** Oscillators and samples running now. */
  running = 0;
  /** How many may run. No limit until the device has shown it needs one. */
  limit = Infinity;
  private from: { audio: number; wall: number } | null = null;
  private late = 0;
  private calm = 0;

  get isTight(): boolean {
    return this.limit !== Infinity;
  }

  get isFull(): boolean {
    return this.running >= this.limit;
  }

  /** Forget the last reading, for when audio was paused on purpose. */
  reset(): void {
    this.from = null;
    this.late = 0;
  }

  /** Compare the two clocks, in seconds and milliseconds. Returns true the moment notes start being skipped. */
  check(audio: number, wall: number): boolean {
    if (!this.from || wall < this.from.wall) {
      this.from = { audio, wall };
      return false;
    }
    const passed = wall - this.from.wall;
    if (passed < WINDOW_MS) return false;
    const share = ((audio - this.from.audio) * 1000) / passed;
    this.from = { audio, wall };
    // A gap this long is a sleeping tab or a changed output, not a heavy loop.
    if (passed > WINDOW_MS * 6 || share <= 0) return false;
    if (share < KEEPING_UP) {
      this.calm = 0;
      this.late += 1;
      // One slow moment can be anything. Two in a row is the loop.
      if (this.late < 2) return false;
      const wasTight = this.isTight;
      this.limit = Math.max(LEAST, Math.floor(Math.min(this.limit, this.running) * Math.max(0.5, share)));
      return !wasTight;
    }
    this.late = 0;
    if (this.isTight && ++this.calm >= CALM_WINDOWS) {
      this.calm = 0;
      this.limit = this.limit * 1.25 > PLENTY ? Infinity : Math.ceil(this.limit * 1.25);
    }
    return false;
  }
}
