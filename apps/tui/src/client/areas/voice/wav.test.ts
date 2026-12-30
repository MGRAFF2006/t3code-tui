import { encodeSpeechWav } from "@t3tools/shared/speech";
import { expect, it } from "vite-plus/test";
import { samplesOf } from "./wav.ts";

const samples = Uint8Array.from({ length: 64 }, (_, index) => index);

it("takes the samples out of a WAV file, also of a recorder that was stopped", () => {
  const file = encodeSpeechWav({ s16le: samples });
  expect(samplesOf(file)).toEqual({ ok: true, s16le: samples });
  for (const size of [0, 0xff_ff_ff_ff]) {
    const stopped = encodeSpeechWav({ s16le: samples });
    new DataView(stopped.buffer).setUint32(40, size, true);
    expect(samplesOf(stopped)).toEqual({ ok: true, s16le: samples });
  }
});

it("refuses what T3 would take for noise", () => {
  const stereo = encodeSpeechWav({ s16le: samples });
  new DataView(stereo.buffer).setUint16(22, 2, true);
  expect(samplesOf(stereo)).toMatchObject({ ok: false });
  expect(samplesOf(encodeSpeechWav({ s16le: new Uint8Array() }))).toMatchObject({ ok: false });
  expect(samplesOf(new Uint8Array(100))).toMatchObject({ ok: false });
});
