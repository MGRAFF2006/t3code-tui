/** What Enter on a setting does. */
import { SYMBOLS } from "../../ui/icons.ts";
import type { App } from "../types.ts";
import type { Done, Setting } from "./types.ts";

const KEYS = 9;

/** Says the new value once it is there. */
const say = (app: App, { name, back }: Setting, value: string, done: Done) => {
  const words = (undo: string | undefined) =>
    app.say(`${name}: ${value.replace(/[.\s]+$/u, "")}${undo === undefined ? "" : `. ${undo}`}`);
  if (done === undefined) words(back);
  else
    void done.then((ok) => {
      if (ok !== false) words(typeof ok === "string" ? ok : back);
    });
};

export function changeSetting(app: App, setting: Setting): void {
  const { change, name, locked } = setting;
  if (locked != null) {
    app.fail(locked);
    return;
  }
  if (change.kind === "open") change.run();
  else if (change.kind === "flip") {
    say(app, setting, change.to, change.set());
  } else if (change.kind === "text")
    app.open({
      kind: "ask",
      title: name,
      about: setting.about,
      placeholder: change.placeholder,
      text: change.text,
      enter: "keep",
      ...(change.lines === true && { multiline: true }),
      run: (text) => {
        const done = change.set(text);
        if (typeof done === "string") return done;
        const line = text.trim().split("\n")[0] ?? "";
        const words = line === "" ? setting.usual : line;
        if (done === null) {
          say(app, setting, words, undefined);
          return null;
        }
        return done.then((answer) => {
          if (typeof answer === "object") return answer.refused;
          say(app, setting, words, Promise.resolve(answer));
          return null;
        });
      },
    });
  else {
    const choices = change.choices();
    const labelled = choices.map((choice) => ({
      ...choice,
      label: `${choice.label}${choice.on ? `  ${SYMBOLS.done}` : ""}`,
      run: () => {
        if (choice.same !== true) say(app, setting, choice.label, choice.set());
      },
    }));
    if (choices.length <= KEYS)
      app.open({
        kind: "choose",
        title: name,
        text: setting.about,
        answers: labelled.map(({ label, note, run }, index) => ({
          key: String(index + 1),
          label,
          ...(note !== undefined && { note }),
          run,
        })),
      });
    else
      app.open({
        kind: "pick",
        title: name,
        placeholder: "Type to filter",
        rows: (query) =>
          labelled
            .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
            .map(({ label, note, on, run }) => ({ key: label, title: label, note, bold: on, run })),
      });
  }
}

export function resetSetting(app: App, setting: Setting): void {
  if (!setting.changed) {
    app.say(`${setting.name} already is as usual.`);
    return;
  }
  say(app, setting, setting.usual, setting.reset());
}
