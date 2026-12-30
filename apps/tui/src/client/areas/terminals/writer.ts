/** Puts what is typed and pasted on the wire in order. The rules are those of the web app's `terminalInputWriter.ts`. */
import {
  chunkTerminalWrite,
  TERMINAL_BRACKETED_PASTE_END,
  TERMINAL_BRACKETED_PASTE_START,
  type TerminalWriteInput,
  terminalWritePhase,
} from "@t3tools/contracts/terminal";

type Write = Pick<TerminalWriteInput, "data" | "bracketedPaste" | "plainWrite">;

const INTERRUPTS: ReadonlySet<string> = new Set(["\x03", "\x04"]);

/** `send` answers false when the server did not take it. */
export function createWriter(send: (write: Write) => Promise<boolean>) {
  let waiting: Promise<void> | null = null;
  let interrupts = 0;

  /** The server holds a split write open until it has the last part, so it always gets an end. */
  const sendSplit = async (data: string, chunks: ReadonlyArray<string>, mine: number) => {
    const pasted =
      data.startsWith(TERMINAL_BRACKETED_PASTE_START) &&
      data.endsWith(TERMINAL_BRACKETED_PASTE_END);
    for (const [index, chunk] of chunks.entries()) {
      const phase = terminalWritePhase(index, chunks.length);
      const taken =
        mine === interrupts &&
        (await send({
          data: chunk,
          ...(phase ? (pasted ? { bracketedPaste: phase } : { plainWrite: phase }) : {}),
        }));
      if (taken) continue;
      if (phase)
        await send(
          pasted
            ? { data: TERMINAL_BRACKETED_PASTE_END, bracketedPaste: "abort" }
            : { data: "", plainWrite: "abort" },
        );
      return;
    }
  };

  return (data: string): void => {
    if (data === "") return;
    if (INTERRUPTS.has(data)) {
      interrupts += 1;
      void send({ data });
      return;
    }
    const chunks = chunkTerminalWrite(data);
    // Keys do not wait for an answer; the connection keeps their order.
    if (waiting === null && chunks.length === 1) return void send({ data });
    const mine = interrupts;
    const next: Promise<void> = (waiting ?? Promise.resolve())
      .then(() => (mine === interrupts ? sendSplit(data, chunks, mine) : undefined))
      .then(() => {
        if (waiting === next) waiting = null;
      });
    waiting = next;
  };
}
