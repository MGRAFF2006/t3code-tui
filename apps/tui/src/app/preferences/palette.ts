/** The setting "Colours": tried on while one moves, put back by Esc. */
import { PALETTES } from "../colours.ts";
import { DEFAULTS } from "../settings.ts";
import type { App } from "../types.ts";
import { BACK, put } from "./own.ts";
import type { Setting } from "./types.ts";

const NOTES: Readonly<Record<string, string>> = {
  terminal: "where they are clear and mean the same",
  ours: "in every terminal",
};
const nameOf = (id: string) => PALETTES.find((each) => each.id === id)?.name ?? id;

function choosePalette(app: App): void {
  const now = app.settings().palette;
  app.open({
    kind: "pick",
    title: "Colours",
    placeholder: "Type to filter",
    enter: "take",
    start: now,
    rows: (query) =>
      PALETTES.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase())).map(
        ({ id, name }) => ({
          key: id,
          title: name,
          note: NOTES[id] ?? "a theme of T3",
          bold: id === now,
          run: () => {
            if (id === now) return;
            put(app, { palette: id });
            app.say(`Colours: ${name}. ${BACK}`);
          },
        }),
      ),
    marked: (id) => app.tryOn({ palette: id }),
    closed: () => app.tryOn(null),
  });
}

export function paletteSetting(app: App): Setting {
  const { palette } = app.settings();
  const { colors } = app.capabilities();
  return {
    id: "palette",
    group: "Look",
    name: "Colours",
    terms: ["theme", "accent", "colors", "palette", ...PALETTES.map(({ name }) => name)],
    about: "Of the accent and the states. Text and background stay those of your terminal.",
    value: nameOf(palette),
    usual: nameOf(DEFAULTS.palette),
    changed: palette !== DEFAULTS.palette,
    change: { kind: "open", run: () => choosePalette(app) },
    reset: () => put(app, { palette: DEFAULTS.palette }),
    back: BACK,
    idle:
      colors === "16" || colors === "none"
        ? `This terminal has ${colors === "none" ? "no" : "16"} colours, so nothing changes here.`
        : null,
  };
}
