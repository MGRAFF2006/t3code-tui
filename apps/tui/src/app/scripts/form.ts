/** One script as a form. What is changed in one that exists counts at once, a new one waits for its last row. */
import type { Script, ScriptInput, Scripts } from "../../client/areas/scripts/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { halfForm, startOver } from "../half-written.ts";
import type { App, PickRow } from "../types.ts";
import { firstLine } from "./words.ts";

const NEW: ScriptInput = {
  name: "",
  command: "",
  icon: "play",
  onWorktree: false,
  agentWaits: false,
  onSettle: false,
  stopOnSettle: false,
  previewUrl: null,
  opensPreview: false,
};
const NAMES = 20;
const yes = (value: boolean) => (value ? "yes" : "no");

export function openScript(
  app: App,
  scripts: Scripts,
  script: Script | null,
  done: () => void,
  /** The project a new one is for. */
  where: string,
): void {
  const id = script?.id ?? null;
  let draft: ScriptInput = script ?? NEW;
  /** One that exists changes at once, so only a new one can be left half-written. */
  const half = id === null ? halfForm(app, `script:${where}`, NEW) : null;
  if (half) draft = half.get();
  /** Comes back with why T3 refused it, for a line that is still open. */
  const put = (next: Partial<ScriptInput>): Promise<string | null> | null => {
    const before = draft;
    draft = { ...draft, ...next };
    app.redraw();
    half?.set(next);
    if (id === null) return null;
    const wanted = draft;
    return app
      .enter(() => scripts.save(id, wanted), {
        say: `${wanted.name} is changed. ^Z undoes`,
        undo: async () => {
          const back = await scripts.save(id, before);
          done();
          return back;
        },
      })
      .then((refused) => {
        // The form never shows what T3 did not take.
        if (refused !== null && draft === wanted) draft = before;
        done();
        app.redraw();
        return refused;
      });
  };
  const ask = (
    title: string,
    text: string,
    more: { readonly placeholder: string; readonly about?: string; readonly multiline?: boolean },
    keep: (text: string) => string | null | Promise<string | null>,
  ) => app.open({ kind: "ask", title, text, enter: "keep", run: keep, ...more });
  const needed =
    (words: string, keep: (text: string) => ReturnType<typeof put>) => (text: string) =>
      text.trim() === "" ? words : keep(text.trim());
  const flip = (key: string, name: string, field: keyof ScriptInput, note?: string): PickRow => ({
    ...formRow(key, name, yes(draft[field] === true), note, NAMES),
    run: () =>
      void put({ [field]: draft[field] !== true })?.then((refused) => {
        if (refused !== null) app.fail(refused);
      }),
  });

  app.open({
    kind: "form",
    title: script ? script.name : "New script",
    rows: () => [
      {
        ...formRow("name", "Name", draft.name || "not written yet", undefined, NAMES),
        writes: true,
        run: () =>
          ask(
            "Name of the script",
            draft.name,
            { placeholder: "Test" },
            needed("A script needs a name.", (name) => put({ name })),
          ),
      },
      {
        ...formRow(
          "command",
          "Command",
          draft.command === "" ? "not written yet" : firstLine(draft.command),
          undefined,
          NAMES,
        ),
        writes: true,
        run: () =>
          ask(
            "Command",
            draft.command,
            {
              placeholder: "pnpm test",
              multiline: true,
              about: "It runs in a terminal of T3 Code.",
            },
            needed("A script needs a command.", (command) => put({ command })),
          ),
      },
      flip("worktree", "In new worktrees", "onWorktree", "by itself"),
      ...(draft.onWorktree
        ? [flip("waits", "The agent waits", "agentWaits", "until it is through")]
        : []),
      flip("settle", "When settled", "onSettle", "by itself, for each settled thread"),
      flip("stop", "Ends when settled", "stopOnSettle", "if it still runs then"),
      {
        ...formRow("page", "Page it serves", draft.previewUrl ?? "none", undefined, NAMES),
        writes: true,
        run: () =>
          ask(
            "Page it serves",
            draft.previewUrl ?? "",
            { placeholder: "http://localhost:3000", about: "Empty: none." },
            (text) => {
              const url = text.trim();
              if (url !== "" && !URL.canParse(url))
                return "It needs a whole address, such as http://localhost:3000.";
              return put({ previewUrl: url || null, ...(url === "" && { opensPreview: false }) });
            },
          ),
      },
      ...(draft.previewUrl === null
        ? []
        : [flip("opens", "Opens that page", "opensPreview", "in T3 Code's desktop app")]),
      ...(id === null
        ? [
            ...(half
              ? startOver(app, {
                  ...half,
                  clear: () => {
                    half.clear();
                    draft = NEW;
                  },
                })
              : []),
            {
              ...formAction("add", "Add script"),
              disabled:
                draft.name === ""
                  ? "it has no name yet"
                  : draft.command === ""
                    ? "it has no command yet"
                    : null,
              run: () => {
                app.closeSheets();
                void app
                  .act(() => scripts.save(null, draft), { say: `${draft.name} is a script now.` })
                  .then((ok) => {
                    if (ok) half?.clear();
                    done();
                  });
              },
            },
          ]
        : []),
    ],
  });
}
