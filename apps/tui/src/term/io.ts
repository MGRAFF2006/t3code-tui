// oxlint-disable effecttsgo/node-builtin-import -- the terminal device itself is the subject
import * as NodeFS from "node:fs";
import * as NodeTty from "node:tty";

export interface TerminalIo {
  size(): { readonly columns: number; readonly rows: number };
  /** Returns how many bytes were taken, 0 when the terminal takes none right now. Throws when it is gone. */
  write(bytes: Uint8Array): number;
  /** Input that is there already, without waiting. Only used while nothing listens. */
  read(): Uint8Array | null;
  /** Raw input, no echo, and Ctrl+C, Ctrl+Z, Ctrl+S and Ctrl+Q as keys. */
  open(onData: (bytes: Uint8Array) => void, onGone: () => void): void;
  /** Stops reading, so that another program can. Raw mode stays until `cooked`. */
  close(): void;
  cooked(): void;
  /** Stops this thread. Only for the moment of leaving, when nothing else may run any more. */
  sleep(milliseconds: number): void;
}

const errorCode = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error ? error.code : undefined;

const { O_RDWR, O_NONBLOCK, O_NOCTTY } = NodeFS.constants;

/** `su -c` and some containers leave a terminal on the standard streams without making it ours. */
const DEVICES = ["/dev/tty", "/proc/self/fd/0", "/proc/self/fd/1"];

function openDevice(flags: number): number | null {
  for (const device of DEVICES) {
    try {
      const descriptor = NodeFS.openSync(device, flags | O_RDWR | O_NOCTTY);
      if (NodeTty.isatty(descriptor)) return descriptor;
      NodeFS.closeSync(descriptor);
    } catch {
      // The next one may work.
    }
  }
  return null;
}

/**
 * The terminal is opened a second time without blocking. Node writes to its own stdout with blocking calls, so a slow
 * link would stop the keyboard, and changing that on the shared handle would also change it for the shell.
 */
export function openTty(): TerminalIo {
  const own = openDevice(O_NONBLOCK);
  if (own === null && !(NodeTty.isatty(0) && NodeTty.isatty(1)))
    throw new Error("This program needs a terminal.");
  let input: NodeTty.ReadStream | null = null;
  let closing: NodeTty.ReadStream | null = null;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  return {
    size() {
      try {
        const [columns, rows] = process.stdout.getWindowSize();
        if (columns > 0 && rows > 0) return { columns, rows };
      } catch {
        // Not a terminal, or it is gone.
      }
      return { columns: 80, rows: 24 };
    },
    write(bytes) {
      try {
        return NodeFS.writeSync(own ?? 1, bytes);
      } catch (error) {
        if (errorCode(error) === "EAGAIN") return 0;
        throw error;
      }
    },
    read() {
      if (own === null) return null;
      const buffer = Buffer.alloc(4096);
      try {
        const length = NodeFS.readSync(own, buffer);
        return length > 0 ? buffer.subarray(0, length) : null;
      } catch {
        return null;
      }
    },
    open(onData, onGone) {
      const stream = new NodeTty.ReadStream(openDevice(0) ?? 0);
      input = stream;
      stream.setRawMode(true);
      stream.on("data", onData);
      const gone = () => {
        if (input === stream) onGone();
      };
      stream.on("end", gone);
      stream.on("error", gone);
      stream.on("close", gone);
    },
    close() {
      const stream = input;
      input = null;
      stream?.pause();
      stream?.removeAllListeners("data");
      closing = stream;
    },
    cooked() {
      try {
        closing?.setRawMode(false);
        closing?.destroy();
      } catch {
        // The terminal is gone.
      }
      closing = null;
    },
    sleep(milliseconds) {
      Atomics.wait(pause, 0, 0, milliseconds);
    },
  };
}
