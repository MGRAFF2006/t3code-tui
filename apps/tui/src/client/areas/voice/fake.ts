import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import {
  SPEAKING_START,
  type SpeakingState,
  TRANSCRIPTION_START,
  type TranscriptionState,
  type VoiceArea,
  type VoiceDirection,
  type VoiceModel,
  type VoicePlace,
  type VoicePlaceId,
  type VoiceState,
} from "./types.ts";

const ok: Result = { ok: true };
const model = (id: string, name: string, rest: Partial<VoiceModel> = {}): VoiceModel => ({
  id,
  name,
  explanation: null,
  state: "there",
  size: null,
  percent: null,
  languages: [],
  recommended: false,
  voices: [],
  ...rest,
});
const LANGUAGES = ["de", "en", "fr", "ja"];
const PARTS = {
  local: "On ",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  elevenlabs: "ElevenLabs",
  xai: "xAI",
} as const;

const place = (host: string, id: VoicePlaceId, rest: Partial<VoicePlace>): VoicePlace => ({
  id,
  name: id === "local" ? `On ${host}` : PARTS[id],
  goes: { host, provider: id === "local" ? null : PARTS[id] },
  ready: true,
  reason: null,
  key: id === "local" ? null : { kind: "stored" },
  costs: id !== "local",
  model: null,
  models: [],
  languages: LANGUAGES,
  detects: true,
  ...rest,
});

const start = (host: string): VoiceState => ({
  loading: false,
  problem: null,
  refused: null,
  locked: null,
  toText: [
    place(host, "local", {
      model: "small",
      models: [
        model("small", "Small", { size: 190_000_000, languages: LANGUAGES }),
        model("large", "Large", {
          explanation: "Understands names better, and takes longer.",
          state: "to download",
          size: 1_600_000_000,
          languages: LANGUAGES,
          recommended: true,
        }),
      ],
    }),
    place(host, "openai", {}),
    place(host, "openrouter", {
      ready: false,
      reason: `${host} has no key for OpenRouter yet.`,
      key: { kind: "none" },
      model: "openai/whisper-large-v3-turbo",
      models: null,
    }),
  ],
  toSound: [
    place(host, "local", {
      ready: false,
      reason: "Its model has to be downloaded first.",
      models: [
        model("speaker", "Speaker", {
          state: "to download",
          size: 340_000_000,
          languages: ["de", "en"],
          voices: [
            { id: "anna", name: "Anna" },
            { id: "ben", name: "Ben" },
          ],
        }),
      ],
      languages: ["de", "en"],
    }),
    place(host, "elevenlabs", { model: "multi", models: null }),
  ],
  words: [{ term: "Wazaari", aliases: ["was sari"] }],
});

/** What `look` finds. */
const FOUND: Readonly<Partial<Record<VoicePlaceId, ReadonlyArray<VoiceModel>>>> = {
  openrouter: [
    model("openai/whisper-large-v3-turbo", "Whisper Large v3 Turbo"),
    model("google/chirp", "Chirp"),
  ],
  elevenlabs: [
    model("multi", "Multilingual", {
      languages: LANGUAGES,
      voices: [
        { id: "v1", name: "Rachel" },
        { id: "v2", name: "Adam" },
      ],
    }),
  ],
};
const STEPS = [12, 38, 71, 94];
const SAID = "Move the golden score timer to the right, please.";

/**
 * A small local model is there to text and a large one can be downloaded, in steps of `simulation.act("voice.step")`. To
 * sound the local one is missing. OpenAI has a key and OpenRouter none. A path with "silence" in it says nothing.
 */
export function fakeVoice(
  simulation: Simulation,
  labelOf: (environmentId: string) => string,
): VoiceArea {
  const machines = new Map<string, Source<VoiceState>>();
  const stopped = new Set<string>();
  const stateOf = (environmentId: string) => {
    const known = machines.get(environmentId) ?? createSignal(start(labelOf(environmentId)));
    machines.set(environmentId, known);
    return known;
  };
  const listOf = (direction: VoiceDirection) => (direction === "to text" ? "toText" : "toSound");
  return {
    voice: (environmentId) => {
      const state = stateOf(environmentId);
      const change = (
        direction: VoiceDirection,
        id: VoicePlaceId,
        work: (now: VoicePlace) => Partial<VoicePlace>,
      ) => {
        const list = listOf(direction);
        state.set({
          ...state.get(),
          [list]: state.get()[list].map((one) => (one.id === id ? { ...one, ...work(one) } : one)),
        });
        return ok;
      };
      const changeModel = (direction: VoiceDirection, id: string, next: Partial<VoiceModel>) =>
        change(direction, "local", ({ models, model: used }) => {
          const all = (models ?? []).map((one) => (one.id === id ? { ...one, ...next } : one));
          const there = all.filter((one) => one.state === "there");
          return {
            models: all,
            model: there.some((one) => one.id === used) ? used : (there[0]?.id ?? null),
            ready: there.length > 0,
            reason: there.length > 0 ? null : "Its model has to be downloaded first.",
          };
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        look: (direction, id) =>
          simulation.act("voice.look", environmentId, () =>
            change(direction, id, ({ models }) => ({ models: FOUND[id] ?? models ?? [] })),
          ),
        setModel: (id) =>
          simulation.act("voice.setModel", environmentId, () =>
            state.get().toText[0]?.models?.some((one) => one.id === id && one.state === "there")
              ? change("to text", "local", () => ({ model: id }))
              : fail("This model has to be downloaded first."),
          ),
        download: async (direction, id) => {
          const begun = await simulation.act("voice.download", environmentId, () =>
            changeModel(direction, id, { state: "downloading", percent: 0 }),
          );
          if (!begun.ok) return begun;
          stopped.delete(id);
          for (const percent of STEPS) {
            await simulation.act("voice.step", environmentId, () => ok);
            if (stopped.has(id))
              return changeModel(direction, id, { state: "to download", percent: null });
            changeModel(direction, id, { percent });
          }
          return changeModel(direction, id, { state: "there", percent: null });
        },
        cancelDownload: async (_direction, id) => {
          stopped.add(id);
          return ok;
        },
        removeModel: (direction, id) =>
          simulation.act("voice.removeModel", environmentId, () =>
            changeModel(direction, id, { state: "to download" }),
          ),
        setKey: (id, key) =>
          simulation.act("voice.setKey", environmentId, () => {
            const next = () =>
              key === null
                ? {
                    key: { kind: "none" as const },
                    ready: false,
                    reason: `${labelOf(environmentId)} has no key for ${PARTS[id]} yet.`,
                  }
                : {
                    key:
                      "source" in key
                        ? { kind: "reference" as const, ...key }
                        : { kind: "stored" as const },
                    ready: true,
                    reason: null,
                  };
            change("to text", id, next);
            return change("to sound", id, next);
          }),
        setWords: (words) =>
          simulation.act("voice.setWords", environmentId, () => {
            state.set({ ...state.get(), words });
            return ok;
          }),
        refresh: () => {},
        close: () => {},
      };
    },

    transcribe: (
      environmentId,
      { path, place: id }: { path: string; place: VoicePlaceId; projectId?: ProjectId },
    ) => {
      const state = createSignal<TranscriptionState>(TRANSCRIPTION_START);
      const finish = (next: Partial<TranscriptionState>) => {
        if (state.get().state === "running") state.set({ ...state.get(), ...next });
      };
      void simulation
        .act("voice.transcribe", environmentId, () => {
          const one = stateOf(environmentId)
            .get()
            .toText.find((each) => each.id === id);
          return one?.ready === true
            ? ok
            : fail(one?.reason ?? "This place is not there any more.");
        })
        .then((answer) =>
          finish(
            answer.ok
              ? { state: "done", text: path.includes("silence") ? "" : SAID }
              : { state: "failed", problem: answer.message },
          ),
        );
      const cancel = () => finish({ state: "cancelled" });
      return { get: state.get, subscribe: state.subscribe, cancel, close: cancel };
    },

    speak: (environmentId, { place: id, speed }) => {
      const state = createSignal<SpeakingState>(SPEAKING_START);
      const set = (next: Partial<SpeakingState>) => state.set({ ...state.get(), ...next });
      let left = 3;
      const ready = simulation
        .act("voice.speak", environmentId, () => {
          const one = stateOf(environmentId)
            .get()
            .toSound.find((each) => each.id === id);
          return one?.ready === true
            ? ok
            : fail(one?.reason ?? "This place is not there any more.");
        })
        .then((answer) => {
          set(
            answer.ok
              ? { state: "speaking", rate: speed }
              : { state: "failed", problem: answer.message },
          );
          return answer;
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        next: async () => {
          const answer = await ready;
          if (!answer.ok) return answer;
          const piece = await simulation.act("voice.next", environmentId, () => ok);
          if (!piece.ok) {
            set({ state: "failed", problem: piece.message });
            return piece;
          }
          left -= 1;
          if (left >= 0) return { ok: true, bytes: new Uint8Array(256).fill(left) };
          set({ state: "done" });
          return { ok: true, bytes: null };
        },
        close: () => {
          left = 0;
        },
      };
    },
  };
}
