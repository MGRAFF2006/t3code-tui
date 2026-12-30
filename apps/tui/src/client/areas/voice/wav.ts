/** The samples of a recording. T3 takes 16 kHz, one channel and 16 bit, without the header of the file. */
const RATE = 16_000;
/** T3's own apps stop there as well. */
const MOST_SECONDS = 5 * 60;

export function samplesOf(
  file: Uint8Array,
):
  | { readonly ok: true; readonly s16le: Uint8Array }
  | { readonly ok: false; readonly message: string } {
  const no = (message: string) => ({ ok: false, message }) as const;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const tag = (at: number) => String.fromCharCode(...file.subarray(at, at + 4));
  if (file.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE")
    return no("The recording is no WAV file.");
  let known = false;
  for (let at = 12; at + 8 <= file.byteLength;) {
    const name = tag(at);
    const from = at + 8;
    const size = view.getUint32(at + 4, true);
    if (name === "fmt " && size >= 16 && from + 16 <= file.byteLength)
      known =
        view.getUint16(from + 2, true) === 1 &&
        view.getUint32(from + 4, true) === RATE &&
        view.getUint16(from + 14, true) === 16;
    if (name === "data") {
      if (!known) return no("The recording has to be 16 kHz, one channel and 16 bit.");
      // A recorder that was stopped can leave the length at nothing or at the most there is.
      const end = size === 0 ? file.byteLength : Math.min(file.byteLength, from + size);
      const s16le = file.subarray(from, end - ((end - from) % 2));
      if (s16le.byteLength === 0) return no("Nothing was recorded.");
      return s16le.byteLength > MOST_SECONDS * RATE * 2
        ? no("The recording is longer than five minutes.")
        : { ok: true, s16le };
    }
    at = from + size + (size % 2);
  }
  return no("The recording is no WAV file.");
}
