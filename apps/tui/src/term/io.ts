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

/**
 * The terminal is opened a second time without blocking. Node writes to its own stdout with blocking calls, so a slow
 * link would stop the keyboard, and changing that on the shared handle would also change it for the shell.
 */
export function openTty(): TerminalIo {
  const { O_RDWR, O_NONBLOCK, O_NOCTTY } = NodeFS.constants;
  const device = NodeFS.openSync("/dev/tty", O_RDWR | O_NONBLOCK | O_NOCTTY);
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
        return NodeFS.writeSync(device, bytes);
      } catch (error) {
        if (errorCode(error) === "EAGAIN") return 0;
        throw error;
      }
    },
    read() {
      const buffer = Buffer.alloc(4096);
      try {
        const length = NodeFS.readSync(device, buffer);
        return length > 0 ? buffer.subarray(0, length) : null;
      } catch {
        return null;
      }
    },
    open(onData, onGone) {
      const stream = new NodeTty.ReadStream(NodeFS.openSync("/dev/tty", O_RDWR | O_NOCTTY));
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
