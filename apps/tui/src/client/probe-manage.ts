/** Order in the list: archive, pins, places, groups, tags, titles. */
// oxlint-disable effecttsgo/global-date -- a probe outside any Effect runtime
import { pause, report, start, until } from "./probe-tools.ts";
import type { T3Client, ThreadRef } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");

async function manage(client: T3Client) {
  const rows = () => client.overview.get().threads;
  const row = (ref: ThreadRef) => rows().find((one) => one.ref.threadId === ref.threadId);
  const sees = (check: () => boolean, wait = 15_000) => until(client.overview, check, wait);
  report(
    "one machine is this computer's own",
    client.overview.get().hosts.filter(({ local }) => local).length === 1,
  );

  const refs: Array<ThreadRef> = [];
  for (const text of ["First of three.", "Second of three.", "Third of three."]) {
    const thread = await start(client, "multi-turn", text);
    if (refs.length === 0) {
      await until(thread, ({ running }) => running);
      const busy = await client.archiveThread(thread.get().ref);
      report("no archive while it works", !busy.ok, said(busy));
    }
    await until(thread, (value) => !value.loading && !value.running, 40_000);
    refs.push(thread.get().ref);
    thread.close();
  }
  const [a, b, c] = refs as [ThreadRef, ThreadRef, ThreadRef];
  await sees(() => refs.every((ref) => row(ref)?.status === "ready"));
  report(
    "rows have a link and settle by themselves",
    row(a)?.link?.startsWith("http") === true && row(a)?.autoSettle === true,
    row(a),
  );

  const index = (ref: ThreadRef) => rows().findIndex((one) => one.ref.threadId === ref.threadId);
  const from = index(a);
  report(
    "it can go down or up",
    row(a)?.moves.up === true || row(a)?.moves.down === true,
    row(a)?.moves,
  );
  const top = await client.moveInList(a, "top");
  report(
    "to the top of its section",
    top.ok && (await sees(() => index(a) < from && row(a)?.moves.up === false)),
    { said: said(top), from, to: index(a), moves: row(a)?.moves },
  );
  const down = await client.moveInList(a, "down");
  report("one down", down.ok && (await sees(() => row(a)?.moves.up === true)), said(down));

  const sleeping = Date.now() + 3_600_000;
  await client.snooze(b, sleeping);
  await sees(() => row(b)?.shelf === "snoozed");
  const pinned = await client.pin(b, true);
  report(
    "a snoozed one is pinned",
    pinned.ok && (await sees(() => row(b)?.pinned === true && row(b)?.shelf === "active")),
    said(pinned),
  );
  const back = await client.undoPin(b);
  report(
    "and back to its snooze",
    back.ok &&
      (await sees(
        () =>
          row(b)?.shelf === "snoozed" &&
          row(b)?.pinned === false &&
          Math.abs((row(b)?.snoozedUntil ?? 0) - sleeping) < 1_000,
      )),
    { said: said(back), until: row(b)?.snoozedUntil },
  );
  await client.snooze(b, null);
  await client.pin(c, true);
  await sees(() => row(c)?.pinned === true && row(b)?.shelf === "active");
  await client.pin(c, false);
  await sees(() => row(c)?.pinned === false);
  const again = await client.undoPin(c);
  report(
    "an unpinned one is pinned again",
    again.ok && (await sees(() => row(c)?.pinned === true)),
    said(again),
  );
  await client.pin(c, false);

  const host = client.overview.get().hosts.find(({ local }) => local)!.environmentId;
  const settings = client.settings(host);
  await until(settings, ({ loading }) => !loading);
  await settings.set("threadGroupsEnabled", false);
  await until(settings, (state) =>
    state.settings.some(({ id, value }) => id === "threadGroupsEnabled" && value === false),
  );
  const off = await client.setGroup([a], { name: "Probe" });
  report("groups are off", !off.ok, said(off));
  await settings.set("threadGroupsEnabled", true);
  await until(settings, (state) =>
    state.settings.some(({ id, value }) => id === "threadGroupsEnabled" && value === true),
  );
  await pause(500);
  const made = await client.setGroup([a, c], { name: "Probe" });
  report(
    "a group of two",
    made.ok &&
      (await sees(() => row(a)?.group?.name === "Probe" && row(c)?.group?.name === "Probe")),
    { made, group: row(a)?.group },
  );
  report("they stand together", Math.abs(index(a) - index(c)) === 1, [index(a), index(c)]);
  const id = made.ok ? (made.id ?? "") : "";
  const joined = await client.setGroup([b], { id });
  report("a third joins", joined.ok && (await sees(() => row(b)?.group?.id === id)), said(joined));
  const named = await client.renameGroup(id, "Renamed");
  report(
    "renamed for all",
    named.ok && (await sees(() => refs.every((ref) => row(ref)?.group?.name === "Renamed"))),
    said(named),
  );
  const left = await client.setGroup(refs, null);
  report(
    "all leave",
    left.ok && (await sees(() => refs.every((ref) => row(ref)?.group === null))),
    said(left),
  );

  const tagged = await client.setTags(a, ["probe", "later"]);
  report("tags", tagged.ok && (await sees(() => row(a)?.tags.length === 2)), {
    said: said(tagged),
    tags: row(a)?.tags,
  });
  const fewer = await client.setTags(a, ["probe"]);
  report("one less", fewer.ok && (await sees(() => row(a)?.tags.join() === "probe")), said(fewer));
  const filter = client.tagFilter(host);
  report(
    "the filter knows it",
    await until(filter, ({ known }) => known.includes("probe")),
    filter.get(),
  );
  const hiding = await client.setTagFilter(host, { on: true, hidden: ["probe"] });
  report(
    "hidden from the list",
    hiding.ok && (await sees(() => row(a) === undefined)) && (await until(filter, ({ on }) => on)),
    said(hiding),
  );
  await client.setTagFilter(host, { on: false, hidden: [] });
  report("and shown again", await sees(() => row(a) !== undefined));

  const own = await client.autoSettle(a, false);
  report(
    "never settles by itself",
    own.ok && (await sees(() => row(a)?.autoSettle === false)),
    said(own),
  );
  await sees(() => row(b)?.titleRunning === false);
  const title = await client.regenerateTitle(b);
  report("a new title, or why not", title.ok ? title.title !== "" : said(title) !== "", title);
  report("and nothing is being written", await sees(() => row(b)?.titleRunning === false));

  const archive = client.archivedThreads();
  const archived = await client.archiveThread(a);
  report(
    "archived",
    archived.ok &&
      (await sees(() => row(a) === undefined)) &&
      (await until(
        archive,
        ({ threads }) => threads.some(({ ref }) => ref.threadId === a.threadId),
        15_000,
      )),
    archive.get().threads[0],
  );
  const restored = await client.unarchiveThread(a);
  report(
    "and back",
    restored.ok &&
      (await sees(() => row(a) !== undefined)) &&
      (await until(
        archive,
        ({ threads }) => threads.every(({ ref }) => ref.threadId !== a.threadId),
        15_000,
      )),
    said(restored),
  );
  await client.archiveThread(b);
  await until(
    archive,
    ({ threads }) => threads.some(({ ref }) => ref.threadId === b.threadId),
    15_000,
  );
  const gone = await client.deleteThread(b);
  report(
    "deleted from the archive",
    gone.ok &&
      (await until(
        archive,
        ({ threads }) => threads.every(({ ref }) => ref.threadId !== b.threadId),
        15_000,
      )),
    said(gone),
  );
  for (const ref of [a, c]) await client.deleteThread(ref);
  report("deleted from the list", await sees(() => row(a) === undefined && row(c) === undefined));
  archive.close();
  settings.close();
}

export const order = { manage };
