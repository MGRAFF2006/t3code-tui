/** Speech as the interface uses it. */
import {
  SPEAKING_START,
  type Speaking,
  type SpeakingState,
  TRANSCRIPTION_START,
  type Transcription,
  type TranscriptionState,
  type Voice,
  VOICE_START,
  type VoiceArea,
  type VoiceState,
} from "./areas/voice/types.ts";
import type { Bridge } from "./worker/bridge.ts";
import { forward } from "./worker/forward.ts";

export const voiceArea = (bridge: Bridge): VoiceArea => ({
  voice: (environmentId) =>
    forward<VoiceState, Voice>(
      bridge.watch<"voice", VoiceState>("voice", [environmentId], VOICE_START),
      ["look", "setModel", "download", "cancelDownload", "removeModel", "setKey", "setWords"],
      ["refresh"],
    ),
  // A new worker gets neither of them again: a service would count it twice, and an answer would begin from the top.
  transcribe: (environmentId, request) =>
    forward<TranscriptionState, Transcription>(
      bridge.watch<"transcribe", TranscriptionState>(
        "transcribe",
        [environmentId, request],
        TRANSCRIPTION_START,
        [environmentId, { ...request, path: "" }],
      ),
      [],
      ["cancel"],
    ),
  speak: (environmentId, request) =>
    forward<SpeakingState, Speaking>(
      bridge.watch<"speak", SpeakingState>("speak", [environmentId, request], SPEAKING_START, [
        environmentId,
        { ...request, markdown: "" },
      ]),
      ["next"],
    ),
});
