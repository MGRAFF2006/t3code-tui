import { expect, it } from "vite-plus/test";
import type { SearchHit, SearchPlace } from "../../client/areas/search/types.ts";
import { type Command, fits, placed } from "./rank.ts";

const command = (name: string, more: Partial<Command<string>> = {}): Command<string> => ({
  item: name,
  terms: [name],
  kind: "command",
  danger: false,
  ...more,
});
const COMMANDS = [
  command("Delete thread", { danger: true }),
  command("Deleted threads"),
  command("Delete worktrees with their threads", { kind: "setting" }),
  command("New thread"),
];
const hit = (key: string, place: SearchPlace) => ({ row: { key }, place }) as unknown as SearchHit;
const names = (...given: Parameters<typeof placed<string>>) =>
  placed(...given).map((each) => (each.kind === "command" ? each.item : each.hit.row.key));

it("puts no command first that takes something away, and settings behind what one can do", () => {
  expect(names(COMMANDS, "delete", [], null)).toEqual([
    "Deleted threads",
    "Delete thread",
    "Delete worktrees with their threads",
  ]);
  expect(names([COMMANDS[0]!], "delete", [], null)).toEqual(["Delete thread"]);
});

it("ranks threads against commands by how well they fit, and forgives a typo only when nothing fits", () => {
  const hits = [hit("said", "phrase"), hit("titled", "title"), hit("other", "message")];
  const weak = { score: 0.5, quality: 0.5, groupQuality: 0.5, strong: true };
  expect(names(COMMANDS, "new thread", hits, weak)).toEqual([
    "New thread",
    "said",
    "titled",
    "other",
  ]);
  expect(fits(COMMANDS, "new thread")).toBe(true);
  expect(fits(COMMANDS, "nwe thread")).toBe(false);
  expect(names(COMMANDS, "nwe thread", [], null)[0]).toBe("New thread");
  expect(names(COMMANDS, "nwe thread", [hit("titled", "title")], weak)).toEqual(["titled"]);
});
