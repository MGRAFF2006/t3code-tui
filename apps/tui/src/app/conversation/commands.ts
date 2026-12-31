/** `/plan`, `/model` and the others that T3 answers itself, and whether the agent knows the rest. */
import type { Suggester, Suggestion } from "../../client/areas/suggest/types.ts";
import type { Delivery } from "../../client/types.ts";
import type { App } from "../types.ts";
import { setFresh, toggleFresh } from "./fresh.ts";
import { goalOrder } from "./goal.ts";
import { deliveryOf } from "./sending.ts";
import type { Sent } from "./box.ts";
import type { Desk } from "./types.ts";

interface Command {
  readonly name: string;
  readonly about: string;
  /** Text can follow it. */
  readonly takesText?: boolean;
  readonly also?: ReadonlyArray<string>;
  /** It makes sense before a thread exists. */
  readonly early?: true;
}
const COMMANDS: ReadonlyArray<Command> = [
  { name: "plan", about: "Plans first, changes nothing", takesText: true, early: true },
  { name: "build", about: "Leaves the plan mode", takesText: true, also: ["default"], early: true },
  { name: "model", about: "Another model or its options", early: true },
  { name: "clear", about: "The agent begins anew here and forgets what was said", takesText: true },
  { name: "new", about: "Starts a new thread, this one stays" },
  { name: "fork", about: "Goes on in a copy of this thread" },
  { name: "side", about: "Opens a side chat", takesText: true, also: ["btw"] },
  { name: "usage", about: "Limits and what was used" },
];
export const SIDE_CHAT_WAITS = "The side chat is ready. It stands in the list of threads.";
const WORD = /^\/([\w:-]+)(?=\s|$)[^\S\n]*/u;

const find = (word: string) =>
  COMMANDS.find(({ name, also }) => name === word || also?.includes(word) === true);

/** `/plan Look at the clock` as the command and the rest of the text. null when it is none for a new thread. */
export function earlyCommand(
  text: string,
): { readonly name: "plan" | "build" | "model"; readonly rest: string } | null {
  const [all, word] = WORD.exec(text.trim()) ?? [];
  const command = word === undefined ? undefined : find(word.toLowerCase());
  if (!command?.early || all === undefined) return null;
  const rest = text.trim().slice(all.length).trim();
  if (rest !== "" && !command.takesText) return null;
  return { name: command.name as "plan" | "build" | "model", rest };
}

export const ownCommands = (query: string, isNew = false): ReadonlyArray<Suggestion> =>
  COMMANDS.filter(
    ({ name, early }) => name.startsWith(query.toLowerCase()) && (!isNew || early === true),
  ).map(({ name, about }) => ({
    id: `own:${name}`,
    kind: "command",
    label: `/${name}`,
    description: about,
    insert: `/${name} `,
  }));

export interface Commands {
  /** What Enter does with this text when it is one of ours: words for the hint, and the deed. */
  readonly own: (text: string) => { readonly words: string; readonly run: () => void } | null;
  /** The word after `/` that this agent does not know. null also while that is being looked up. */
  readonly unknown: (text: string) => string | null;
  readonly knows: (command: string) => boolean | null;
  readonly close: () => void;
}

export function createCommands(host: {
  readonly app: App;
  readonly desk: () => Desk;
  readonly start: () => Suggester;
  /** Suggestions stand above the box, so Enter takes one and sends nothing. */
  readonly isChoosing: () => boolean;
  readonly changed: () => void;
  /** Says why it was not sent. "back": the text is in the box again, and not in the conversation. */
  readonly failed: (sent: Sent, message: string) => "back" | "kept";
}): Commands {
  const { app } = host;
  let suggester: Suggester | null = null;
  let stop = () => {};

  /** Whatever was typed since stays in the box. */
  const send = async (text: string, delivery: Delivery, fresh: boolean) => {
    const { handle, box, reader } = host.desk();
    const sent = box.made(text);
    reader.toEnd();
    const result = await handle.send(sent.text, delivery, { fresh });
    return result.ok ? null : host.failed(sent, result.message);
  };

  const mode = async (to: "plan" | "default", rest: string) => {
    const { handle, box } = host.desk();
    const done = await app.act(() => handle.setInteractionMode(to), {
      say: to === "plan" ? "Plan mode. Nothing is changed." : "Build mode.",
    });
    if (rest === "") return;
    // Like any message: while the agent works it waits or steers, as Enter is set.
    if (done) await send(rest, deliveryOf(host.desk(), "enter"), false);
    else box.putBack(box.made(`/${to === "plan" ? "plan" : "build"} ${rest}`));
  };

  const anew = async (text: string) => {
    const { running } = host.desk().handle.get();
    const refused = await send(text, running ? "queue" : "send", true);
    if (refused !== "kept") setFresh(host.desk(), refused === "back");
  };

  const aside = async (text: string) => {
    const isHere = app.here();
    const made = await app.busy("Opening a side chat", app.client.sideChat(host.desk().ref));
    if (!made.ok) {
      const { box } = host.desk();
      box.putBack(box.made(`/side ${text}`));
      return app.fail(made.message);
    }
    if (isHere(SIDE_CHAT_WAITS)) app.openThread(made.ref, { aside: true });
    const handle = app.client.open(made.ref);
    const sent = await handle.send(text, "send");
    if (!sent.ok) {
      handle.draft.set(text);
      app.fail(sent.message);
    }
    handle.close();
  };

  const knows = (command: string): boolean | null => {
    if (suggester === null) {
      suggester = host.start();
      stop = suggester.subscribe(host.changed);
    }
    if (suggester.get().text !== command) suggester.update(command, command.length);
    const { text: of, pending, problem, items } = suggester.get();
    if (of !== command || pending || problem !== null) return null;
    const name = command
      .slice(1)
      .replace(/^skill:/u, "")
      .toLowerCase();
    return items.some(({ label }) => label.slice(1).toLowerCase() === name);
  };

  return {
    own: (text) => {
      const ordered = goalOrder(host.desk(), text);
      if (ordered !== null) return ordered;
      const [all, word] = WORD.exec(text.trim()) ?? [];
      const command = word === undefined ? undefined : find(word.toLowerCase());
      if (!command || all === undefined) return null;
      const rest = text.trim().slice(all.length).trim();
      if (rest !== "" && !command.takesText) return null;
      const { name } = command;
      const run = {
        plan: () => void mode("plan", rest),
        build: () => void mode("default", rest),
        model: () => app.table.run("option.model"),
        clear: () => (rest === "" ? toggleFresh(host.desk()) : void anew(rest)),
        new: () => app.table.run("app.new"),
        fork: () => app.table.run("thread.fork"),
        side: () => (rest === "" ? app.table.run("thread.sideChat") : void aside(rest)),
        usage: () => app.table.run("usage.open"),
      }[name];
      return run
        ? {
            words:
              rest === ""
                ? `run /${name}`
                : name === "side"
                  ? "ask aside"
                  : name === "clear"
                    ? "send, begin anew"
                    : name,
            run,
          }
        : null;
    },
    knows,
    unknown: (text) => {
      const word = WORD.exec(text.trim())?.[1];
      if (word === undefined || host.isChoosing()) return null;
      return knows(`/${word}`) === false ? `/${word}` : null;
    },
    close: () => {
      stop();
      suggester?.close();
    },
  };
}
