/** Settings of the conversation that belong to this terminal. */
import type { App } from "../types.ts";
import { one } from "./own.ts";
import type { Setting } from "./types.ts";

export const enterInBox = (app: App): Setting =>
  one(
    app,
    "enterInBox",
    [
      ["send", "sends", "^J makes a new line"],
      ["line", "makes a new line", "^S sends"],
    ],
    {
      group: "Conversation",
      name: "Enter in the box",
      terms: ["send", "new line", "newline", "return", "shortcut", "submit"],
      about: "In a thread and in a new one. Fields of one line and sheets keep Enter.",
    },
  );

export const openAt = (app: App): Setting =>
  one(
    app,
    "openAt",
    [
      ["end", "at the end"],
      ["mine", "at my last message"],
    ],
    {
      group: "Conversation",
      name: "Open a thread",
      terms: ["position", "scroll", "last message", "start", "bottom"],
      about: "Only when nothing in it is new. What is new always comes first.",
    },
  );

export const toolCalls = (app: App): Setting =>
  one(
    app,
    "toolCalls",
    [
      ["all", "all"],
      ["failed", "only what failed", "a group says how many it leaves out"],
      ["none", "none", "the answers and what they changed stay"],
    ],
    {
      group: "Conversation",
      name: "Tool calls",
      terms: ["commands", "hide", "successful", "zen", "work"],
      about: "What runs or waits for you is always shown. a on a turn opens all of it.",
    },
  );

export const backgroundUpdates = (app: App): Setting =>
  one(
    app,
    "backgroundUpdates",
    [
      ["shown", "shown"],
      ["folded", "folded", "what a newer one replaced goes into “Worked for …”"],
    ],
    {
      group: "Conversation",
      name: "Background updates",
      terms: ["subagents", "wake", "fold", "notices"],
      about: "What the agent says while something still runs behind its turn.",
    },
  );

export const formulas = (app: App): Setting =>
  one(
    app,
    "formulas",
    [
      ["source", "as written", "$x^2$"],
      ["unicode", "in Unicode", "x², when all of it has an exact form"],
    ],
    {
      group: "Conversation",
      name: "Formulas",
      terms: ["math", "latex", "tex", "katex"],
      about: "One that cannot be shown whole stays as it was written. c copies the source.",
    },
  );
