/** The machines this terminal knows. */
import type { Machine, MachineList } from "../../client/areas/machines/types.ts";
import { drawList } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../../ui/blocks/list.ts";
import { inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { leaveOut, leftOut } from "../connect/known.ts";
import { count } from "../format.ts";
import type { App, Page } from "../types.ts";
import { openMachine, PHASES } from "./machine.ts";

const ADD = "add";
const BACK = "back:";
const EMPTY: Arranged = { body: [], pinned: [] };

export interface EnvironmentPage extends Page {
  readonly list: MachineList;
  readonly machine: () => Machine | null;
}

/** `mark`: the machine the bar begins on. */
export function createEnvironments(
  app: App,
  mark: Machine["environmentId"] | null = null,
): EnvironmentPage {
  const machines = app.client.machines();
  let state: ListState = { ...LIST_START, mark };
  let list: Arranged = EMPTY;
  let height = 10;
  const stop = machines.subscribe(() => app.redraw("data"));
  const marked = () =>
    machines.get().machines.find(({ environmentId }) => environmentId === state.mark) ?? null;
  const set = (next: ListState) => {
    state = next;
    app.redraw();
  };
  const enter = () => {
    const machine = marked();
    if (machine) openMachine(app, machines, machine.environmentId);
    else if (state.mark === ADD) app.table.run("connect.machine");
    else if (state.mark?.startsWith(BACK)) leaveOut(app, state.mark.slice(BACK.length), false);
  };
  const rowOf = ({ environmentId, label, phase, version, update, on, outlived }: Machine): Item => {
    const threads = app
      .overview()
      .threads.filter((row) => row.ref.environmentId === environmentId).length;
    const works = phase === "connected";
    return {
      kind: "row",
      key: environmentId,
      icon: works ? icon("done") : phase === "blocked" ? icon("failed") : icon("offline"),
      title: outlived ? `${label}, as it was before` : label,
      tone: on ? "normal" : "quiet",
      columns: [
        quiet(threads === 0 ? "" : count(threads, "thread")),
        update.running !== null
          ? inked(update.running, "working")
          : update.latest !== null
            ? inked(`${update.latest} is there`, "woke")
            : quiet(version ?? ""),
        phase === "blocked" ? inked(PHASES[phase], "failed") : quiet(PHASES[phase]),
      ],
    };
  };
  const add = (key: string, title: string): Item => ({
    kind: "row",
    key,
    icon: null,
    title,
    tone: "quiet",
    columns: [],
  });

  return {
    key: "environments",
    list: machines,
    machine: marked,
    title: () => ({ text: "Machines" }),
    places: () => ["environments", "read"],
    marked: () => (marked() ? ["machine"] : []),
    hints: () => [
      "page.step",
      { id: "page.enter", label: marked() ? "open" : "add one" },
      ...(marked()?.phase === "reconnecting" || marked()?.phase === "offline" ? ["app.goOn"] : []),
      ...(marked() ? ["environment.forget", "app.menu"] : []),
      "page.back",
    ],
    status: () => {
      const all = machines.get().machines;
      return {
        left: machines.get().lookingForUpdates ? [quiet("Asking for updates")] : [],
        right: all.length === 0 ? [] : [quiet(count(all.length, "machine"))],
      };
    },
    body: (surface, view) => {
      height = surface.height;
      const { machines: all, loading } = machines.get();
      if (loading && all.length === 0) {
        for (const [row, line] of paragraph("Loading", surface.width, { style: QUIET }).entries())
          surface.line(row + 1, line);
        return { above: 0, below: 0 };
      }
      list = arrange([
        ...all.map(rowOf),
        ...leftOut(app).map((name) => add(`${BACK}${name}`, `Name ${name} again`)),
        add(ADD, "Connect a machine"),
      ]);
      state = reconcile(state, list, height);
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{}, {}, {}],
        focused: view.active,
        callingWords: () => "",
        onClick: (key) => {
          app.focusPage();
          state = markKey(state, list, height, key);
          enter();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const machine = marked();
      if (state.mark === null) return [];
      if (!machine)
        return [
          quiet(
            state.mark === ADD
              ? "One that is known, over SSH, or by a link"
              : "It is known and not connected, and the list leaves it out",
          ),
        ];
      const { problem, system, routes, label } = machine;
      if (machine.outlived)
        return [quiet(`${label} was set up anew and has a row of its own. x removes this one.`)];
      if (problem !== null) return [inked(problem, "woke")];
      const route = routes.find(({ active }) => active);
      return [
        { text: system ?? "" },
        ...(route ? [quiet(`   ${route.name}${route.address ? `  ${route.address}` : ""}`)] : []),
      ];
    },
    moves: {
      step: (by) => set(move(state, list, height, by)),
      turn: (by) => set(turnList(state, list, height, by)),
      edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
      enter,
      copy: () => {
        const address = marked()?.routes.find(({ active }) => active)?.address;
        if (address) app.copy(address, "Address");
      },
    },
    close: () => {
      stop();
      machines.close();
    },
  };
}
