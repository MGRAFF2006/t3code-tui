// oxlint-disable effecttsgo/global-timers -- no Effect in this layer, it must start at once and stop synchronously
import type { TerminalIo } from "./io.ts";
import { STATUS_QUERY } from "./sequences.ts";

const RETRY = 4;
/** Frames wait once this much more than one round trip lies between us and what the terminal has drawn. */
const MAX_LAG = 80;
const FENCE_BYTES = 2_000;
const FENCE_LOST = 3_000;
/** Allowed on the way until the first answer tells how long a round trip takes. */
const FIRST_BYTES = 48_000;

/**
 * Bytes to the terminal. Two things can hold them up: the device takes no more, or, over SSH, they pile up in buffers
 * on the way that the device knows nothing about. For the second, a question goes out behind the frames now and then,
 * and the time until its answer shows the pile.
 */
export class Output {
  private queue: Array<Uint8Array> = [];
  private retry: ReturnType<typeof setTimeout> | null = null;
  private patience: ReturnType<typeof setTimeout> | null = null;
  private fences: Array<number> = [];
  private unfenced = 0;
  private skipped = false;
  /** The terminal never answers, so nothing can be known about the way there. */
  private silent = false;
  private readonly io: TerminalIo;
  private readonly now: () => number;
  private readonly onDrain: () => void;
  private readonly onGone: () => void;
  /** The shortest recent round trip, or null while the terminal has not answered yet. */
  roundTrip: number | null = null;

  constructor(io: TerminalIo, now: () => number, onDrain: () => void, onGone: () => void) {
    this.io = io;
    this.now = now;
    this.onDrain = onDrain;
    this.onGone = onGone;
  }

  /** The questions at the start hold the first fence. */
  fenceSent(): void {
    this.fences.push(this.now());
    this.unfenced = 0;
  }

  /** The terminal answered a fence: everything before it is on the screen. */
  answered(): void {
    const sent = this.fences.shift();
    if (sent === undefined) return;
    const time = this.now() - sent;
    // Rises slowly, so that a changed route is noticed but a pile is not taken for one.
    this.roundTrip = Math.min(time, (this.roundTrip ?? time) + 1);
    this.drained();
  }

  private ready(): boolean {
    if (this.queue.length > 0) return false;
    if (this.roundTrip === null) return this.silent || this.unfenced < FIRST_BYTES;
    const oldest = this.fences[0];
    if (oldest === undefined) return true;
    const waiting = this.now() - oldest;
    if (waiting > FENCE_LOST) {
      this.fences = [];
      return true;
    }
    return waiting < this.roundTrip + MAX_LAG;
  }

  private drained(): void {
    if (!this.skipped || !this.ready()) return;
    this.skipped = false;
    if (this.patience !== null) clearTimeout(this.patience);
    this.patience = null;
    this.onDrain();
  }

  frame(text: string): boolean {
    if (!this.ready()) {
      this.skipped = true;
      this.patience ??= setTimeout(() => {
        this.patience = null;
        // Nothing came back at all. Go on rather than stand still for ever.
        if (this.queue.length === 0) this.fences = [];
        if (this.roundTrip === null) this.silent = true;
        this.drained();
      }, FENCE_LOST);
      return false;
    }
    this.unfenced += text.length;
    const fence = this.roundTrip !== null && this.unfenced >= FENCE_BYTES;
    if (fence) this.fenceSent();
    this.write(fence ? text + STATUS_QUERY : text);
    return true;
  }

  write(text: string): void {
    this.queue.push(Buffer.from(text, "utf8"));
    if (this.retry === null) this.flush();
  }

  private flush(): void {
    this.retry = null;
    try {
      if (!this.push()) this.retry = setTimeout(() => this.flush(), RETRY);
      else this.drained();
    } catch {
      this.queue = [];
      this.onGone();
    }
  }

  /** Returns false while something is left. */
  private push(): boolean {
    while (this.queue.length > 0) {
      const next = this.queue[0]!;
      const taken = this.io.write(next);
      if (taken < next.length) {
        this.queue[0] = next.subarray(taken);
        return false;
      }
      this.queue.shift();
    }
    return true;
  }

  /** Writes everything before returning, unless the terminal takes nothing for too long. */
  finish(text: string, limit: number): boolean {
    this.stop();
    this.queue.push(Buffer.from(text, "utf8"));
    const end = this.now() + limit;
    try {
      while (!this.push()) {
        if (this.now() > end) {
          this.queue = [];
          return false;
        }
        this.io.sleep(2);
      }
      return true;
    } catch {
      this.queue = [];
      return false;
    }
  }

  /** Forgets what is on the way, but keeps bytes that were begun. */
  stop(): void {
    if (this.retry !== null) clearTimeout(this.retry);
    if (this.patience !== null) clearTimeout(this.patience);
    this.retry = null;
    this.patience = null;
    this.fences = [];
    this.unfenced = 0;
    this.skipped = false;
  }
}
