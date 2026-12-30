/** How diffs look, for all of them. */
import { formRow } from "../../ui/blocks/sheet.ts";
import type { Settings } from "../settings.ts";
import type { App } from "../types.ts";

const LAYOUTS: Readonly<Record<Settings["diffLayout"], readonly [string, string]>> = {
  auto: ["when there is room", "from 160 columns for the diff alone"],
  split: ["always", "the diff takes the whole screen"],
  stacked: ["never", "old lines above the new ones"],
};
const STARTS: Readonly<Record<Settings["diffFiles"], readonly [string, string]>> = {
  some: ["the first ones", "up to a few screens"],
  open: ["all", "can take a moment for large changes"],
  closed: ["none", "a list of files"],
};

const after = <A extends string>(values: Readonly<Record<A, unknown>>, now: A): A => {
  const keys = Object.keys(values) as Array<A>;
  return keys[(keys.indexOf(now) + 1) % keys.length]!;
};

export function openDisplay(app: App, changed: () => void): void {
  const change = (patch: Partial<Settings>) => () => {
    app.change(patch);
    changed();
  };
  app.open({
    kind: "form",
    title: "How changes are shown",
    rows: () => {
      const { diffLayout, diffFiles, diffIgnoreWhitespace, diffColours } = app.settings();
      return [
        {
          ...formRow("layout", "Side by side", ...LAYOUTS[diffLayout], 24),
          run: change({ diffLayout: after(LAYOUTS, diffLayout) }),
        },
        {
          ...formRow("files", "Files open at the start", ...STARTS[diffFiles], 24),
          run: change({ diffFiles: after(STARTS, diffFiles) }),
        },
        {
          ...formRow(
            "blanks",
            "Changes of blanks only",
            diffIgnoreWhitespace ? "ignored" : "shown",
            undefined,
            24,
          ),
          run: change({ diffIgnoreWhitespace: !diffIgnoreWhitespace }),
        },
        {
          ...formRow(
            "colours",
            "Colours of changes",
            diffColours === "red-green" ? "red and green" : "blue and orange",
            undefined,
            24,
          ),
          run: change({
            diffColours: diffColours === "red-green" ? "blue-orange" : "red-green",
          }),
        },
      ];
    },
  });
}
