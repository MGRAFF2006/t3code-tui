/**
 * Speaking instead of typing. A recording begins with a key and never by itself, it is on top of everything while it runs,
 * and before the first one the person has chosen where it goes.
 */
import type { Transcription, VoicePlace } from "../../client/areas/voice/types.ts";
import { removeFile } from "../../client/files.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import type { App, Dictation, Sheet } from "../types.ts";
import {
  CHANGED_LATER,
  choices,
  choose,
  chosenPlace,
  goesTo,
  forWhich,
  goesUp,
  voiceOf,
} from "./kept.ts";
import { whenKnown } from "./known.ts";
import { pickModel } from "./models.ts";
import { LONGEST_MS, RECORD_PROGRAMS, type Recording, startRecording } from "./recorder.ts";

const TICK_MS = 200;
const SILENT_MS = 3_000;
/** So long nobody saw the line: a window too small, another question above it, a page that could not be drawn. */
const UNSEEN_MS = 1_500;
const PLAIN_BARS = [".", ":", "|", "#"];
const BARS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

interface Taken {
  readonly recording: Recording;
  readonly target: Dictation;
  readonly place: VoicePlace;
}
interface State {
  now: "idle" | "starting" | "recording" | "writing";
  /** Not turned into text yet. */
  left: Taken | null;
  work: Transcription | null;
}
const states = new WeakMap<App, State>();
const stateOf = (app: App): State => {
  const known = states.get(app) ?? { now: "idle", left: null, work: null };
  states.set(app, known);
  return known;
};
export const isWriting = (app: App) => stateOf(app).now === "writing";

const timeOf = (milliseconds: number) => {
  const seconds = Math.floor(milliseconds / 1_000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
/** A voice is far below the loudest there can be, so the steps are not even. */
const barOf = (level: number, unicode: boolean) => {
  const bars = unicode ? BARS : PLAIN_BARS;
  return bars[Math.min(bars.length - 1, Math.floor(Math.sqrt(level) * bars.length))]!;
};

/** Where what is said goes. Choosing is the yes to it, so nothing is chosen beforehand. */
export function pickPlace(
  app: App,
  target: Pick<Dictation, "environmentId">,
  then: () => void,
): void {
  const voice = voiceOf(app, target.environmentId);
  const now = choices(app).dictate[target.environmentId];
  app.open({
    kind: "pick",
    title: `Where does what you say${forWhich(app, target.environmentId)} go?`,
    placeholder: CHANGED_LATER,
    enter: "take it",
    rows: (query) =>
      voice
        .get()
        .toText.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))
        .map((place) => {
          const take = () => {
            choose(app, {
              dictate: { ...choices(app).dictate, [target.environmentId]: place.id },
            });
            then();
          };
          const canDownload =
            place.id === "local" &&
            place.models?.some(({ state }) => state === "to download" || state === "there") ===
              true;
          return {
            key: place.id,
            title: goesUp(place, "to text"),
            bold: place.id === now,
            note: [
              place.costs && place.ready ? "on the account of your key" : "",
              place.ready || !canDownload ? "" : "after a download",
            ]
              .filter(Boolean)
              .join(", "),
            disabled:
              place.ready || canDownload ? null : (place.reason ?? "It cannot be used yet."),
            run: () => {
              if (place.ready) take();
              else
                pickModel(app, target.environmentId, "to text", (id) => {
                  void app
                    .act(() => voice.setModel(id), { busy: "Taking the model into use" })
                    .then((ok) => ok && take());
                });
            },
          };
        }),
  });
}

export function dictate(app: App, target: Dictation): void {
  const state = stateOf(app);
  if (state.now === "writing") {
    state.work?.cancel();
    return;
  }
  if (state.now !== "idle") return;
  if (state.left !== null) {
    offerLeft(app, state.left, target);
    return;
  }
  const overSsh = Boolean(process.env.SSH_CONNECTION || process.env.SSH_TTY);
  if (overSsh && !choices(app).overSsh) {
    app.open({
      kind: "choose",
      title: "This client runs over SSH",
      text: "The microphone in here is that of the computer at the other end, not the one in front of you. The dictation of your own system types into this window like a keyboard, and T3 Code on a phone can listen too.",
      answers: [
        { key: "n", label: "Leave it", run: () => {} },
        {
          key: "y",
          label: "Record there anyway",
          run: () => {
            choose(app, { overSsh: true });
            dictate(app, target);
          },
        },
      ],
    });
    return;
  }
  void whenKnown(app, target.environmentId, () => {
    const place = chosenPlace(app, target.environmentId);
    if (place?.ready === true) void record(app, target, place);
    else {
      if (place) app.say(place.reason ?? `${place.name} cannot be used now.`);
      pickPlace(app, target, () => dictate(app, target));
    }
  });
}

async function record(app: App, target: Dictation, place: VoicePlace): Promise<void> {
  const state = stateOf(app);
  if (state.now !== "idle") return;
  state.now = "starting";
  let finish = () => {};
  const recording = await app.busy(
    "Opening the microphone",
    startRecording(app.kept, app.clock.now, () => finish()),
  );
  if (recording === null) {
    state.now = "idle";
    app.fail(`No microphone could be opened. It needs one, and ${RECORD_PROGRAMS}.`);
    return;
  }
  state.now = "recording";
  const taken: Taken = { recording, target, place };
  let isOver = false;
  const over = (then: () => void) => {
    if (isOver) return;
    isOver = true;
    stopTick();
    app.mark(null);
    recording.stop();
    state.now = "idle";
    then();
  };
  const write = () => over(() => writeDown(app, taken));
  // After five minutes, or when the microphone was unplugged. What was said is not lost.
  finish = () => {
    write();
    app.closeSheet(sheet);
  };
  let stopTick = () => {};
  /** Nothing is recorded that nobody can see. What was said until then waits, and is not sent by itself. */
  const breakOff = (why: string) =>
    over(() => {
      state.left = taken;
      // A question that came above it stays.
      app.closeSheet(sheet);
      app.whenQuiet(`The recording ended because ${why}. “Dictate” goes on with it.`);
    });
  let seenAt = app.clock.now();
  const isThere = () =>
    app
      .overview()
      .hosts.some(
        ({ environmentId, phase }) =>
          environmentId === target.environmentId && phase === "connected",
      );
  const tick = () => {
    // First of all, so that nothing below can end the watching.
    stopTick = app.clock.later(TICK_MS, tick);
    if (app.clock.now() - seenAt > UNSEEN_MS) breakOff("it was out of sight");
    else if (!isThere()) breakOff(`${place.goes.host} is not connected`);
    else app.redraw("data");
  };
  tick();
  app.mark("● Recording");
  const title = (): ReadonlyArray<Span> => [
    inked(`● Recording ${timeOf(recording.length())}`, "failed", { bold: true }),
    quiet("  "),
    inked(barOf(recording.level(), app.capabilities().unicode), "failed"),
  ];
  const sheet: Sheet = {
    kind: "choose",
    get title() {
      seenAt = app.clock.now();
      return title();
    },
    text: () => {
      const length = recording.length();
      const more =
        length > SILENT_MS && !recording.heard()
          ? " Nothing is heard yet. Is the right microphone chosen, and is it on?"
          : length > LONGEST_MS - 30_000
            ? " It ends by itself after five minutes, and that is soon."
            : "";
      return `${goesUp(place, "to text")}.${more}`;
    },
    answers: [
      { key: "t", label: "Done, write it into the message", run: write },
      {
        key: "x",
        label: "Throw it away",
        run: () =>
          over(() => {
            recording.drop();
            app.say("Thrown away. Nothing was sent.");
          }),
      },
    ],
    enter: "t",
    instead: [
      { keys: "t Enter Esc", label: "done", run: () => app.closeSheet(sheet) },
      { keys: "x", label: "throw away" },
    ],
    get loud() {
      return app.capabilities().colors === "none";
    },
    // Esc means done as well, and throws nothing away.
    closed: () => queueMicrotask(write),
  };
  app.open(sheet);
}

function writeDown(app: App, taken: Taken): void {
  const state = stateOf(app);
  const { recording, target, place } = taken;
  const { language, words } = choices(app);
  state.now = "writing";
  state.left = taken;
  const work = app.client.transcribe(target.environmentId, {
    path: recording.path,
    place: place.id,
    language: language === "auto" && !place.detects ? (place.languages[0] ?? "auto") : language,
    words,
    ...(target.projectId !== null && { projectId: target.projectId }),
  });
  state.work = work;
  const done = new Promise<void>((resolve) => {
    const look = () => {
      const { state: now } = work.get();
      if (now === "running") return;
      stop();
      resolve();
    };
    const stop = work.subscribe(look);
    queueMicrotask(look);
  });
  const who = place.goes.provider ?? place.goes.host;
  void app.busy(`${who} writes down what you said`, done).then(() => {
    const { state: how, text, problem } = work.get();
    work.close();
    state.now = "idle";
    state.work = null;
    if (how === "failed") {
      app.fail(
        `${problem ?? "It could not be turned into text."} The recording is still here.`,
        () => writeDown(app, taken),
      );
      return;
    }
    state.left = null;
    removeFile(recording.path);
    if (how === "cancelled") app.say("Thrown away.");
    else if ((text ?? "").trim() === "") app.say("Nothing was said, as far as it could hear.");
    else target.put(text!.trim());
  });
}

function offerLeft(app: App, taken: Taken, target: Dictation): void {
  const state = stateOf(app);
  app.open({
    kind: "choose",
    title: `A recording of ${timeOf(taken.recording.length())} is not written down yet`,
    text: `It goes ${goesTo(taken.place, "to text")}.`,
    answers: [
      { key: "n", label: "Leave it", run: () => {} },
      { key: "r", label: "Try it again", run: () => writeDown(app, { ...taken, target }) },
      {
        key: "x",
        label: "Throw it away",
        run: () => {
          state.left = null;
          taken.recording.drop();
          app.say("Thrown away.");
        },
      },
    ],
  });
}
