/** Everything about speech in one form, for one machine: what T3 leaves to this client, and what everybody there shares. */
import type { VoiceDirection, VoicePlace, VoiceWord } from "../../client/areas/voice/types.ts";
import type { Host } from "../../client/types.ts";
import { formRow } from "../../ui/blocks/sheet.ts";
import { count } from "../format.ts";
import { withMachine } from "../projects/add.ts";
import { askSecret, secretWords } from "../secrets/ask.ts";
import type { App, PickRow } from "../types.ts";
import { pickReader } from "./aloud.ts";
import { pickPlace } from "./dictate.ts";
import { choices, choose, goesTo, voiceOf } from "./kept.ts";
import { whenKnown } from "./known.ts";
import { pickModel } from "./models.ts";

const NAMES = 18;
const NOT_YET = "asked before the first time";
const [SLOWEST, FASTEST] = [0.7, 1.5];

/** `Wazaari: was sari, wasari`, one word in each line. */
const writeWords = (words: ReadonlyArray<VoiceWord>) =>
  words
    .map(({ term, aliases }) => (aliases.length === 0 ? term : `${term}: ${aliases.join(", ")}`))
    .join("\n");
export function readWords(text: string): ReadonlyArray<VoiceWord> {
  return text.split("\n").flatMap((line) => {
    const [term = "", ...rest] = line.split(":");
    const aliases = rest
      .join(":")
      .split(",")
      .map((alias) => alias.trim())
      .filter(Boolean);
    return term.trim() === "" ? [] : [{ term: term.trim(), aliases }];
  });
}
const languageName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
};

function form(app: App, { environmentId, label }: Host): void {
  const voice = voiceOf(app, environmentId);
  const placeOf = (direction: VoiceDirection): VoicePlace | null => {
    const { dictate, aloud } = choices(app);
    const { toText, toSound } = voice.get();
    return direction === "to text"
      ? (toText.find(({ id }) => id === dictate[environmentId]) ?? null)
      : (toSound.find(({ id }) => id === aloud[environmentId]?.place) ?? null);
  };
  const row = (
    key: string,
    name: string,
    value: string,
    note: string,
    run: () => void,
  ): PickRow => ({
    ...formRow(key, name, value, note, NAMES),
    run,
  });
  const askWords = (
    title: string,
    about: string,
    words: ReadonlyArray<VoiceWord>,
    keep: (words: ReadonlyArray<VoiceWord>) => void,
  ) =>
    app.open({
      kind: "ask",
      title,
      about: `${about} One in each line. Behind a colon what is heard instead of it.`,
      placeholder: "Wazaari: was sari, wasari",
      text: writeWords(words),
      multiline: true,
      enter: "keep",
      run: (text) => {
        keep(readWords(text));
        return null;
      },
    });
  const pickFrom = (
    title: string,
    values: ReadonlyArray<{ readonly id: string; readonly name: string }>,
    now: string | null,
    take: (id: string) => void,
  ) =>
    app.open({
      kind: "pick",
      title,
      placeholder: "Type to filter",
      enter: "take it",
      ...(now !== null && { start: now }),
      rows: (query) =>
        values
          .filter(({ id, name }) =>
            `${name} ${id}`.toLowerCase().includes(query.trim().toLowerCase()),
          )
          .map(({ id, name }) => ({ key: id, title: name, bold: id === now, run: () => take(id) })),
    });
  const changeAloud = (next: {
    readonly model?: string | null;
    readonly voice?: string | null;
  }) => {
    const { aloud } = choices(app);
    const now = aloud[environmentId];
    if (now) choose(app, { aloud: { ...aloud, [environmentId]: { ...now, ...next } } });
  };
  /** A service is only asked for what it has when somebody wants to choose from it. */
  const modelsOf = async (direction: VoiceDirection) => {
    const place = placeOf(direction);
    if (place?.models === null) {
      const looked = await app.busy(`Asking ${place.name}`, voice.look(direction, place.id));
      if (!looked.ok) {
        app.fail(looked.message);
        return [];
      }
    }
    return placeOf(direction)?.models ?? [];
  };

  const toText = (): ReadonlyArray<PickRow> => {
    const place = placeOf("to text");
    const { language, words } = choices(app);
    return [
      row("dictate", "What you say goes", place ? goesTo(place, "to text") : NOT_YET, "", () =>
        pickPlace(app, { environmentId }, () => {}),
      ),
      ...(place?.id === "local"
        ? [
            row(
              "model",
              "Its model",
              place.models?.find(({ id }) => id === place.model)?.name ?? "none yet",
              "for everybody there",
              () =>
                pickModel(app, environmentId, "to text", (id) => {
                  void app.act(() => voice.setModel(id), { say: "Changed for everybody there." });
                }),
            ),
          ]
        : []),
      row(
        "language",
        "Language",
        language === "auto" ? "found out by itself" : languageName(language),
        "",
        () =>
          pickFrom(
            "Which language do you speak?",
            [
              { id: "auto", name: "Found out by itself" },
              ...((place ?? voice.get().toText[0])?.languages.map((id) => ({
                id,
                name: languageName(id),
              })) ?? []),
            ],
            language,
            (id) => choose(app, { language: id }),
          ),
      ),
      row(
        "words",
        "Your words",
        words.length === 0 ? "none" : count(words.length, "word"),
        "names and terms",
        () =>
          askWords(
            "Your words",
            "Written the way you want them, on every machine.",
            words,
            (next) => choose(app, { words: next }),
          ),
      ),
      {
        ...row(
          "shared",
          "Shared words",
          voice.get().words.length === 0 ? "none" : count(voice.get().words.length, "word"),
          `for everybody on ${label}`,
          () => {
            const before = voice.get().words;
            askWords("Shared words", `For everybody who dictates on ${label}.`, before, (next) => {
              void app.act(() => voice.setWords(next), {
                say: "Changed for everybody there. ^Z undoes",
                undo: () => voice.setWords(before),
              });
            });
          },
        ),
        disabled: voice.get().locked,
      },
    ];
  };

  const toSound = (): ReadonlyArray<PickRow> => {
    const place = placeOf("to sound");
    const { aloud, speed, skipCode } = choices(app);
    const chosen = aloud[environmentId];
    const model = place?.models?.find(({ id }) => id === (chosen?.model ?? place.model));
    const voices = model?.voices ?? [];
    return [
      row("aloud", "Answers go", place ? goesTo(place, "to sound") : NOT_YET, "", () =>
        pickReader(app, environmentId, () => {}),
      ),
      ...(place
        ? [
            row("reader", "Its model", model?.name ?? "the usual one", "", () => {
              if (place.id === "local") {
                pickModel(app, environmentId, "to sound", (id) =>
                  changeAloud({ model: id, voice: null }),
                );
                return;
              }
              void modelsOf("to sound").then((models) => {
                if (models.length > 0)
                  pickFrom("Which model reads?", models, model?.id ?? null, (id) =>
                    changeAloud({ model: id, voice: null }),
                  );
              });
            }),
            row(
              "voice",
              "Voice",
              voices.find(({ id }) => id === chosen?.voice)?.name ?? "the usual one",
              "",
              () =>
                void modelsOf("to sound").then((models) => {
                  const now =
                    models.find(({ id }) => id === (chosen?.model ?? place.model)) ?? models[0];
                  if (now && now.voices.length > 0)
                    pickFrom("Which voice?", now.voices, chosen?.voice ?? null, (id) =>
                      changeAloud({ model: now.id, voice: id }),
                    );
                  else app.say("This model has one voice.");
                }),
            ),
          ]
        : []),
      row("speed", "Speed", speed === 1 ? "as it is spoken" : `${speed} times`, "", () =>
        app.open({
          kind: "ask",
          title: "How fast?",
          about: `1 is as it is spoken. From ${SLOWEST} to ${FASTEST}.`,
          placeholder: "1",
          text: String(speed),
          enter: "keep",
          run: (text) => {
            const next = Number(text.trim().replace(",", "."));
            if (!(next >= SLOWEST && next <= FASTEST))
              return `Write a number from ${SLOWEST} to ${FASTEST}.`;
            choose(app, { speed: next });
            return null;
          },
        }),
      ),
      row("code", "Code in answers", skipCode ? "is left out" : "is read too", "", () => {
        choose(app, { skipCode: !skipCode });
        app.redraw();
      }),
    ];
  };

  const keys = (): ReadonlyArray<PickRow> =>
    voice
      .get()
      .toText.flatMap(({ id, name, key }) => (key === null ? [] : [{ id, name, key }]))
      .map(({ id, name, key }, index) => ({
        ...row(
          `key:${id}`,
          index === 0 ? "Keys" : "",
          `${name}  ${secretWords(app, environmentId, key)}`,
          index === 0 ? `kept on ${label}` : "",
          () => {
            const ask = () =>
              askSecret(app, {
                environmentId,
                name: `Key of ${name}`,
                about: `${label} keeps it and uses it for what is dictated and read aloud.`,
                takesReference: true,
                take: async (secret) =>
                  app.act(() => voice.setKey(id, secret), { say: `${name} can be used now.` }),
              });
            if (key.kind === "none") ask();
            else
              app.open({
                kind: "choose",
                title: `Key of ${name}`,
                text: "The same key is used to write down and to read aloud.",
                answers: [
                  { key: "n", label: "Leave it", run: () => {} },
                  { key: "c", label: "Another key", run: ask },
                  {
                    key: "x",
                    label: "Take it away",
                    note: `for everybody on ${label}`,
                    run: () =>
                      void app.act(() => voice.setKey(id, null), {
                        say: `The key of ${name} is gone.`,
                      }),
                  },
                ],
              });
          },
        ),
        disabled: voice.get().locked,
      }));

  app.open({
    kind: "form",
    title: `Speech with ${label}`,
    rows: () => [...toText(), ...toSound(), ...keys()],
  });
}

export function openVoiceSettings(app: App, host: Host | null): void {
  const open = (one: Host) => void whenKnown(app, one.environmentId, () => form(app, one));
  if (host) open(host);
  else withMachine(app, "Speech with which machine?", open);
}
