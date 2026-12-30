/** What Enter on a setting does, on the page and from Ctrl+K. */
import { SYMBOLS } from "../../ui/icons.ts";
import type { App } from "../types.ts";
import { settingOf } from "./sources.ts";
import type { Scope, Setting } from "./types.ts";

const KEYS = 9;

/** Values can come from somewhere else and take a moment, so what is said is read again. */
const say = (app: App, scope: Scope, { id, name }: Setting) => {
  const now = settingOf(app, scope.key, id);
  if (now) app.say(`${name}: ${now.value}`);
};

export function changeSetting(app: App, scope: Scope, setting: Setting): void {
  const { change, name, locked } = setting;
  if (locked != null) {
    app.fail(locked);
    return;
  }
  if (change.kind === "open") change.run();
  else if (change.kind === "flip") {
    change.set();
    say(app, scope, setting);
  } else if (change.kind === "text")
    app.open({
      kind: "ask",
      title: name,
      about: setting.about,
      placeholder: change.placeholder,
      text: change.text,
      enter: "keep",
      run: (text) => {
        const problem = change.set(text);
        if (problem === null) say(app, scope, setting);
        return problem;
      },
    });
  else {
    const choices = change.choices();
    const labelled = choices.map((choice) => ({
      ...choice,
      label: `${choice.label}${choice.on ? `  ${SYMBOLS.done}` : ""}`,
      run: () => {
        choice.set();
        say(app, scope, setting);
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

export function resetSetting(app: App, scope: Scope, setting: Setting): void {
  if (!setting.changed) {
    app.say(`${setting.name} already is as usual.`);
    return;
  }
  setting.reset();
  say(app, scope, setting);
}
