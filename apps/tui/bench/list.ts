/**
 * What the list costs with 2,000 threads in 40 projects: the whole program on a screen in memory, with the demo client.
 * From apps/tui: `bun bench/list.ts`, or `THREADS=200 bun bench/list.ts`. Compare two versions on a quiet machine, taking turns.
 */
import type { Overview, ThreadRow } from "../src/client/types.ts";
import { createFakeClient } from "../src/client/fake.ts";
import { createTestApp } from "../src/app/testing.ts";

const THREADS = Number(process.env.THREADS ?? 2000);
const PROJECTS = 40;
const WORDS = "timer display Größe 日本語 backup calendar penalty export mirror login".split(" ");

const fake = createFakeClient();
const first = fake.overview.get();
const { environmentId } = first.threads[0]!.ref;
const projects = Array.from({ length: PROJECTS }, (_, index) => ({
  ...first.projects[0]!,
  id: `p${index}` as Overview["projects"][number]["id"],
  title: `project-${index}`,
}));
let now: Overview = {
  ...first,
  projects,
  threads: Array.from({ length: THREADS }, (_, index): ThreadRow => {
    const threadId = `t${index}` as ThreadRow["ref"]["threadId"];
    const { id, title } = projects[index % PROJECTS]!;
    return {
      ...first.threads[index % first.threads.length]!,
      ref: { environmentId, threadId },
      key: `${environmentId}:${threadId}`,
      title: `Task ${index}: ${WORDS[index % 10]} and ${WORDS[(index * 7) % 10]}`,
      projectId: id,
      projectTitle: title,
    };
  }),
};
const listeners = new Set<() => void>();
const client = {
  ...fake,
  overview: {
    get: () => now,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  },
};
let changed = 0;
/** One thread gets another title, as when an agent names it. */
const change = () => {
  changed += 1;
  const index = (changed * 37) % THREADS;
  const threads = [...now.threads];
  threads[index] = { ...threads[index]!, title: `${threads[index]!.title}.` };
  now = { ...now, threads };
  for (const listener of listeners) listener();
};

async function time(name: string, times: number, work: (index: number) => Promise<void>) {
  const took: Array<number> = [];
  for (let index = 0; index < times; index += 1) {
    const start = performance.now();
    await work(index);
    took.push(performance.now() - start);
  }
  took.sort((a, b) => a - b);
  const at = (share: number) => took[Math.floor(times * share)]!.toFixed(1).padStart(7);
  process.stdout.write(
    `${name.padEnd(24)} best quarter ${at(0.25)}   middle ${at(0.5)}   p95 ${at(0.95)} ms\n`,
  );
}

const test = createTestApp({ client, size: [120, 40] });
await test.pass(0);
const second = async () => {
  change();
  await test.pass(1000);
};
await time("bar down", 400, () => test.play("<down>"));
await time("page down", 100, () => test.play("<pagedown>"));
await test.play("<home>");
await time("a change each second", 200, second);
await time("a second without one", 200, () => test.pass(1000));
await time("^K, and Esc", 60, () => test.play("<ctrl+k>", "<escape>"));
await test.play("<ctrl+k>");
await time("a letter in ^K", 100, (index) => test.play(index % 2 ? "<backspace>" : "t"));
await time("a change with ^K open", 100, second);
await test.play("<escape>f");
await time("a letter in the filter", 100, (index) => test.play(index % 2 ? "<backspace>" : "d"));
await test.play("dis");
await time("a change with a filter", 100, second);
process.exit(0);
