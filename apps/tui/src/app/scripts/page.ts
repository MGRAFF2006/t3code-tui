/** The scripts of a project: its commands by name, and what its `t3.json` offers. */
import type { Script, ScriptInput, Scripts } from "../../client/areas/scripts/types.ts";
import type { Project } from "../../client/types.ts";
import { plainly } from "../../client/secrets.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { count } from "../format.ts";
import { createList } from "../list.ts";
import { forgetCommands } from "../terminal/actions.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { openScript } from "./form.ts";
import { openTakeOver } from "./take-over.ts";
import { byItself, firstLine, roleOf } from "./words.ts";

const NEW = "new";

export interface ScriptsPage extends Page {
  readonly script: () => Script | null;
  readonly scripts: Scripts;
  readonly create: () => void;
  readonly remove: () => void;
  readonly canMove: (by: 1 | -1) => boolean;
  readonly shift: (by: 1 | -1) => void;
  readonly useMachines: () => void;
}

export function createScriptsPage(app: App, project: Project): ScriptsPage {
  const { environmentId, id, title } = project;
  const scripts = app.client.scripts(environmentId, id);
  let offered: ReadonlyArray<ScriptInput> = [];
  let problem: string | null = null;
  let closed = false;
  const look = () =>
    void app.client.suggestedScripts(environmentId, id).then((found) => {
      if (closed) return;
      offered = found.ok ? found.scripts : [];
      problem = found.ok ? null : found.message;
      app.redraw("data");
    });
  look();
  /** ^K offers them too, and a script that was taken over is not offered any more. */
  const changed = () => {
    forgetCommands(app);
    look();
  };
  const stop = scripts.subscribe(() => app.redraw("data"));

  const rowOf = (key: string, script: ScriptInput, tone: "normal" | "quiet"): Item => ({
    kind: "row",
    key,
    icon: null,
    title: plainly(script.name),
    tone,
    columns: [quiet(roleOf(script)), quiet(firstLine(script.command))],
  });
  const list = createList(app, {
    id: `scripts:${environmentId}:${id}`,
    items: () => {
      const { loading, problem: wrong, scripts: all, locked } = scripts.get();
      if (loading || wrong !== null) return [{ kind: "heading", text: wrong ?? "Loading" }];
      // T3 leaves them out for whoever may only read, so an empty list says nothing of the project.
      if (locked !== null && all.length === 0)
        return [{ kind: "heading", text: `You may not see the scripts of ${title}. ${locked}` }];
      return [
        ...all.map((script) => rowOf(`script:${script.id}`, script, "normal")),
        ...(offered.length > 0
          ? [{ kind: "heading" as const, text: "Offered by t3.json, not taken over" }]
          : []),
        ...offered.map((script, index) => rowOf(`offer:${index}`, script, "quiet")),
        ...(locked === null
          ? [
              {
                kind: "row" as const,
                key: NEW,
                icon: null,
                title: "New script",
                tone: "quiet" as const,
                columns: [],
              },
            ]
          : []),
      ];
    },
    empty: () => "",
    enter: () => enter(),
  });
  const script = () =>
    scripts.get().scripts.find((each) => `script:${each.id}` === list.mark()) ?? null;
  const offer = () => offered.find((_, index) => `offer:${index}` === list.mark()) ?? null;
  /** Says why it cannot be changed, if so. */
  const isLocked = () => {
    const { locked } = scripts.get();
    if (locked !== null) app.fail(locked);
    return locked !== null;
  };
  const create = () => {
    if (!isLocked()) openScript(app, scripts, null, changed, `${environmentId}:${id}`);
  };
  const enter = () => {
    const [now, new_] = [script(), offer()];
    if (list.mark() === NEW) create();
    else if (isLocked()) return;
    else if (now) openScript(app, scripts, now, changed, `${environmentId}:${id}`);
    else if (new_) openTakeOver(app, scripts, new_, changed);
  };
  /** Where it goes: before that one, or null for the end. undefined: nowhere. */
  const target = (by: 1 | -1): string | null | undefined => {
    const all = scripts.get().scripts;
    const at = all.findIndex((each) => each.id === script()?.id);
    if (at < 0 || at + by < 0 || at + by >= all.length) return undefined;
    return (by < 0 ? all[at - 1] : all[at + 2])?.id ?? null;
  };

  return {
    key: `scripts:${environmentId}:${id}`,
    script,
    scripts,
    create,
    remove: () => {
      const now = script();
      if (!now || isLocked()) return;
      app.open({
        kind: "choose",
        title: `Remove “${now.name}”?`,
        text: `${firstLine(now.command)}\nIt cannot be run by its name any more, and T3 Code no longer runs it by itself.`,
        answers: [
          {
            key: "y",
            label: "Remove it",
            run: () =>
              void app
                .act(() => scripts.remove(now.id), { say: `${now.name} is removed.` })
                .then(changed),
          },
          { key: "n", label: "Keep it", run: () => {} },
        ],
      });
    },
    canMove: (by) => target(by) !== undefined,
    shift: (by) => {
      const [now, before] = [script(), target(by)];
      if (now && before !== undefined && !isLocked())
        void app.act(() => scripts.move(now.id, before));
    },
    useMachines: () => {
      if (isLocked()) return;
      app.open({
        kind: "choose",
        title: `Use the scripts of the machine for ${title}?`,
        text: `${count(scripts.get().scripts.length, "script")} of this project alone ${scripts.get().scripts.length === 1 ? "is" : "are"} removed.`,
        answers: [
          {
            key: "y",
            label: "Remove them",
            run: () =>
              void app
                .act(() => scripts.useMachines(), { say: `${title} uses those of the machine.` })
                .then(changed),
          },
          { key: "n", label: "Keep them", run: () => {} },
        ],
      });
    },
    title: () => ({ text: "Project scripts", where: title }),
    places: () => ["scripts", "read"],
    marked: () => [...(script() ? ["script"] : []), "scripts"],
    hints: (): ReadonlyArray<HintEntry> => [
      "page.step",
      ...(script() || offer() || list.mark() === NEW
        ? [
            {
              id: "page.enter",
              label: offer() ? "read it" : list.mark() === NEW ? "write one" : "change",
            },
          ]
        : []),
      "script.remove",
      "app.menu",
      "page.back",
    ],
    status: () => {
      const { scripts: all, own, loading } = scripts.get();
      return {
        left: loading || own || all.length === 0 ? [] : [quiet("those of the machine")],
        right: all.length === 0 ? [] : [quiet(count(all.length, "script"))],
      };
    },
    body: list.body,
    moves: {
      ...list.moves,
      copy: () => {
        const now = script() ?? offer();
        if (now) app.copy(now.command, "Command");
      },
    },
    foot: () => {
      if (scripts.get().locked !== null && script() === null && offer() === null) return [];
      const now = script() ?? offer();
      if (problem !== null && now === null) return [inked(`t3.json: ${problem}`, "woke")];
      if (now === null) return [];
      const itself = byItself(now).join(" ");
      return offer()
        ? [{ text: "Never ran. " }, quiet(itself || "Enter shows all of it.")]
        : [{ text: itself || "It runs from ^K, in a terminal of the thread." }];
    },
    close: () => {
      closed = true;
      stop();
      scripts.close();
    },
  };
}
