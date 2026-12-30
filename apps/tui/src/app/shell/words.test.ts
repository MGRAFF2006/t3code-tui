/** Letters that wait and words that do nothing, in the list and while reading. */
import { describe, expect, it } from "vite-plus/test";
import { key } from "../../ui/testing.ts";
import { createTestApp } from "../testing.ts";
import { WAIT_MS } from "./words.ts";

const NOTHING = "Nothing done: letters are commands.";

const list = () => {
  const test = createTestApp({ size: [80, 24] });
  const settled = () =>
    test.client.overview.get().threads.filter((row) => row.shelf === "settled").length;
  const begun = settled();
  const marked = () => test.screen.text().match(/^▎.*$/mu)?.[0] ?? "";
  return { test, settled: () => settled() - begun, marked };
};
const reading = async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play("<ctrl+k>golden<enter>", "<escape>");
  const ref = test.app.page().thread!()!;
  return { test, draft: () => test.client.open(ref).draft.get() };
};
/** Everything in one burst, without the pause that `play` makes after a step. */
const burst = (test: ReturnType<typeof createTestApp>, keys: string) => {
  for (const part of keys.split(/(<[^<>]+>)/u))
    if (/^<.+>$/u.test(part)) test.screen.send(key(part.slice(1, -1)));
    else if (part !== "") test.screen.type(part);
};

describe("a letter that changes something", () => {
  it("acts after a moment alone, with its hint in bold until then", async () => {
    const { test, settled } = list();
    burst(test, "s");
    await test.pass(0);
    const at = test.screen.find("s settle")!;
    expect(test.screen.cell(at.x + 2, at.y).bold).toBe(true);
    expect(settled()).toBe(0);
    await test.pass(WAIT_MS);
    expect(settled()).toBe(1);
  });

  it.each(["ss", "sj", "js", "jjs", "gjs", "gjjs", "jjsj", "jjss"])(
    "settles the same in %s, however fast it is typed",
    async (keys) => {
      const [fast, slow] = [list(), list()];
      burst(fast.test, keys);
      await fast.test.pass(WAIT_MS);
      await slow.test.play(...keys);
      const titles = ({ test }: ReturnType<typeof list>) =>
        test.client.overview
          .get()
          .threads.flatMap((row) => (row.shelf === "settled" ? [row.title] : []));
      expect(titles(fast)).toEqual(titles(slow));
      expect(fast.test.screen.text()).not.toContain(NOTHING);
    },
  );

  it("goes on over a row it is not for", async () => {
    const [fast, slow] = [list(), list()];
    burst(fast.test, "jsjsj");
    await fast.test.pass(WAIT_MS);
    await slow.test.play("j", "j", "j");
    expect(fast.settled()).toBe(0);
    expect(fast.marked()).toBe(slow.marked());
  });

  it("ticks two rows with v j v j", async () => {
    const { test } = list();
    burst(test, "vjvj");
    await test.pass(WAIT_MS);
    expect(test.screen.text()).toContain("2 threads ticked");
  });
});

describe("a letter that leads to another thread", () => {
  /** Golden is settled, and the next one that waits for somebody opens: an approval. */
  const slowly = async (words: string, pace: number) => {
    const { test, settled } = list();
    await test.play("<ctrl+k>golden<enter>", "<escape>");
    const before = test.app.page().thread!()!.threadId;
    for (const letter of words) {
      burst(test, letter);
      await test.pass(pace);
    }
    burst(test, "<enter>");
    await test.pass(100);
    return { test, settled, before };
  };

  it.each([450, 600, 900])(
    "keeps a slow sentence from the next one, %s ms a letter",
    async (pace) => {
      const { test, settled, before } = await slowly("so what is wrong here?", pace);
      expect(settled()).toBe(1);
      const next = test.app.page().thread!()!;
      expect(next.threadId).not.toBe(before);
      const { entries, requests } = test.client.open(next).get();
      expect(requests).toHaveLength(1);
      expect(entries.some((entry) => "text" in entry && entry.text.includes("what is wrong"))).toBe(
        false,
      );
      expect(test.client.open(next).draft.get()).toBe("");
      expect(test.screen.text()).toContain(
        "This is another page now, so what was typed on did nothing.",
      );
    },
  );

  it("answers there again after a second without a key", async () => {
    const { test } = await slowly("so", 450);
    await test.pass(1_100);
    const next = test.app.page().thread!()!;
    await test.play("y");
    await test.pass(1_000);
    expect(test.client.open(next).get().requests).toHaveLength(0);
  });
});

describe("a word", () => {
  it.each(["so what<enter>", "Scoreboard<enter>", "very good<enter>", "s1<enter>", "z !<enter>"])(
    "does nothing in the list: %s",
    async (keys) => {
      const { test, settled, marked } = list();
      const before = marked();
      burst(test, keys);
      await test.pass(WAIT_MS);
      expect(settled()).toBe(0);
      expect(marked()).toBe(before);
      expect(test.app.isFree()).toBe(true);
      expect(test.app.page().places()).toContain("list");
      expect(test.screen.text()).toContain(NOTHING);
    },
  );

  it("does nothing either where its first letter opens a menu or connects a machine", async () => {
    const { test } = await reading();
    const title = test.app.rowOf(test.app.page().thread!()!)!.title;
    for (const letter of ["m", "e", "r", "g", "e", "<enter>"]) {
      burst(test, letter);
      await test.pass(350);
    }
    expect(test.app.rowOf(test.app.page().thread!()!)!.title).toBe(title);
    expect(test.app.isFree()).toBe(true);
    const other = list().test;
    for (const letter of ["j", "a", "h", "<enter>"]) {
      burst(other, letter);
      await other.pass(350);
    }
    expect(other.app.isFree()).toBe(true);
    expect(other.app.page().places()).toContain("list");
  });

  it("comes into the box with Tab while reading, not sent", async () => {
    const { test, draft } = await reading();
    burst(test, "Scoreboard shows the wrong time<enter>");
    await test.pass(3_000);
    expect(test.screen.text()).toContain(`${NOTHING} Tab writes “Scoreboard shows`);
    await test.play("<tab>", "!");
    expect(draft()).toBe("Scoreboard shows the wrong time!");
  });

  it("keeps the letters before it that only moved", async () => {
    const { test, draft } = await reading();
    burst(test, "now it works<enter>");
    await test.pass(0);
    await test.play("<tab>");
    expect(draft()).toBe("now it works");
  });

  it.each([
    ["now it works", 350],
    ["kannst du das", 200],
    ["kannst du das", 390],
  ])("keeps all letters of %s at %s ms", async (sentence, pace) => {
    const { test, draft } = await reading();
    for (const letter of sentence) {
      burst(test, letter);
      await test.pass(pace);
    }
    await test.play("<tab>");
    expect(draft()).toBe(sentence);
  });

  it("does nothing with Enter right behind m", async () => {
    const { test } = await reading();
    burst(test, "m<enter>");
    await test.pass(WAIT_MS);
    expect(test.app.isFree()).toBe(true);
    expect(test.screen.text()).toContain(NOTHING);
  });

  it("is dropped by any other key, and ^C only drops it", async () => {
    const { test, draft } = await reading();
    burst(test, "Scoreboard<ctrl+c>");
    await test.pass(0);
    expect(test.screen.text()).not.toContain(NOTHING);
    burst(test, "<ctrl+c>");
    await test.pass(0);
    expect(test.hasQuit()).toBe(false);
    await test.play("<tab>");
    expect(draft()).toBe("");
  });

  it("is over after a second, and then letters are commands again", async () => {
    const { test, settled } = list();
    burst(test, "so");
    await test.pass(1_100);
    await test.play("s");
    expect(settled()).toBe(1);
  });
});

it("shows enough of the words at 80 columns to know them again, in one row", async () => {
  const { test } = list();
  burst(test, "Scoreboard zeigt die falsche Zeit");
  await test.pass(100);
  expect(test.screen.row(23)).toMatch(/\^N writes “Scoreboard ze.*…” to a new agent/u);
});

it("^N in the list takes the words to a new agent, behind what was begun there", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+n>Mine<escape>");
  await test.pass(1_000);
  burst(test, "Scoreboard shows the wrong time");
  await test.pass(100);
  expect(test.screen.row(29)).toMatch(
    /Nothing done: letters are commands\. \^N writes “Scoreboard shows the.*” to a new agent/u,
  );
  await test.play("<ctrl+n>");
  expect(test.app.page().key).toBe("new-thread");
  expect(test.screen.text()).toMatch(/❯ Mine\n\s*\n\s*Scoreboard shows the wrong time/u);
  await test.play("!");
  expect(test.screen.text()).toContain("wrong time!");
});

it("offers the box in sight beside the list first, and Tab takes the words there", async () => {
  const test = createTestApp({ size: [140, 40] });
  await test.play("<ctrl+k>golden<enter>", "<escape>", "<escape>");
  expect(test.app.page().places()).toContain("list");
  const ref = test.app.beside()!.thread!()!;
  burst(test, "Scoreboard shows the wrong time");
  await test.pass(100);
  expect(test.screen.row(39)).toContain(
    "Tab writes “Scoreboard shows the wrong time” there, ^N to a new agent",
  );
  await test.play("<tab>", "!");
  expect(test.client.open(ref).draft.get()).toBe("Scoreboard shows the wrong time!");
});

it.each([
  ["ja<enter>", false],
  ["a<enter>", false],
  ["a", true],
])("%s in the list opens Connect: %s", async (keys, opens) => {
  const { test } = list();
  burst(test, keys);
  await test.pass(WAIT_MS);
  expect(test.app.isFree()).toBe(!opens);
  expect(test.screen.text().includes(NOTHING)).toBe(!opens);
});

it("a Ctrl key that does nothing here says what it is for", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>projects<enter>", "<ctrl+s>");
  expect(test.screen.row(29)).toContain("^S does nothing here. Elsewhere: ");
  // One that nobody has a use for says nothing.
  await test.pass(5_000);
  await test.play("<ctrl+y>");
  expect(test.screen.row(29)).not.toContain("does nothing");
});
