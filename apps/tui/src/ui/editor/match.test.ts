import { describe, expect, it } from "@effect/vitest";
import { letters, markedSpans, pick, pickModel } from "./match.ts";

const seen = (name: string, ranges: Parameters<typeof markedSpans>[1]) =>
  markedSpans(name, ranges)
    .map(({ text, style }) => (style?.underline ? `[${text}]` : text))
    .join("");

describe("picking", () => {
  const commands = [
    ["Open diff", "changes"],
    ["Settings"],
    ["New thread", "chat"],
    ["Rename thread"],
    ["Größe ändern"],
  ] as const;
  const found = (query: string) =>
    pick(commands, query, (terms) => terms).map(({ item, ranges }) => seen(item[0], ranges));

  it.each([
    ["", ["Open diff", "Settings", "New thread", "Rename thread", "Größe ändern"]],
    ["thread", ["New [thread]", "Rename [thread]"]],
    ["new th", ["[New] [th]read"]],
    ["changes", ["Open diff"]],
    ["grosse", []],
    ["große", ["[Größe] ändern"]],
    ["setings", ["[Settings]"]],
    ["zzz", []],
  ])("%s", (query, names) => {
    expect(found(query)).toEqual(names);
  });

  it("models like the model picker, favourites first", () => {
    const models = [
      { driverKind: "claude", providerDisplayName: "Claude", name: "Claude Opus 5.5" },
      { driverKind: "claude", providerDisplayName: "Claude", name: "Claude Sonnet 5.5" },
      { driverKind: "codex", providerDisplayName: "Codex", name: "GPT Sonar", isFavorite: true },
    ];
    const names = (query: string) =>
      pickModel(models, query, (model) => model).map(({ item, ranges }) => seen(item.name, ranges));
    expect(names("son")).toEqual(["GPT [Son]ar", "Claude [Son]net 5.5"]);
    expect(names("5.5 opus")).toEqual(["Claude [Opus] [5.5]"]);
  });
});

it.each([
  ["src/clock/clock.ts", "clock", "src/clock/[clock].ts"],
  ["src/clock.ts", "sct", "[s]rc/clo[c]k.[t]s"],
  ["src/Größe.ts", "grö", "src/[Grö]ße.ts"],
  ["Größe.ts", "gross", "[Größ]e.ts"],
  ["src/clock.ts", "xyz", "src/clock.ts"],
])("marks letters in %s for %s", (name, query, marked) => {
  expect(seen(name, letters(name, query))).toBe(marked);
});
