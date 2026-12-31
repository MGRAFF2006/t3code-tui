/**
 * A thread on a machine this terminal is not connected to, read through one that is linked to it. Nothing can be sent
 * there from here, so it has no line.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadRef } from "../../client/types.ts";
import { inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { KnownAgents } from "../conversation/agents.ts";
import { createOpens, openableOf } from "../conversation/opens.ts";
import { createPictures } from "../conversation/pictures.ts";
import { createReader } from "../conversation/reader.ts";
import { createRefused } from "../conversation/refused.ts";
import { createView } from "../conversation/view.ts";
import { wordsOf } from "../conversation/words.ts";
import type { App, Page } from "../types.ts";

const ONLY_READ = "This thread can only be read here.";

/** Its agents are known to the other machine alone. What they did still stands in the conversation. */
const NO_AGENTS: KnownAgents = {
  asking: (agent) => agent,
  want: () => {},
  find: () => null,
  all: () => [],
  stop: async () => ({ ok: false, message: ONLY_READ }),
  version: () => 0,
  close: () => {},
};

export function createLinkedThread(app: App, through: EnvironmentId, ref: ThreadRef): Page {
  const thread = app.client.openLinked(through, ref);
  const dataCame = () => app.redraw("data");
  const loadEarlier = () => {
    const { hasEarlier, loadingEarlier } = thread.get();
    if (hasEarlier && !loadingEarlier && reader.nearStart())
      void app.act(() => thread.loadEarlier());
  };
  const reader = createReader(() => {
    loadEarlier();
    app.redraw();
  }, app.clock.now);
  const opens = createOpens(thread, dataCame);
  const view = createView({
    app,
    handle: thread,
    ref,
    opens,
    agents: NO_AGENTS,
    pictures: createPictures(app, ref.environmentId, {
      webUrl: () => null,
      images: async () => ({ ok: false, message: "Pictures of this thread stay on its machine." }),
      changed: dataCame,
    }),
    refused: createRefused(() => null),
    isReading: () => true,
  });
  const reading = () => {
    const marked = reader.marked();
    return marked !== null && "entry" in marked ? marked.entry : null;
  };
  const stop = thread.subscribe(() => {
    opens.tend(thread.get(), reading());
    dataCame();
  });
  opens.tend(thread.get(), null);
  const helper = () =>
    app.overview().hosts.find(({ environmentId }) => environmentId === through)?.label ??
    "the linked machine";
  const enter = () => {
    const marked = reader.marked();
    if (marked === null) return null;
    const entry = reading();
    if (entry && "thread" in entry && entry.thread !== null) {
      const { thread: other } = entry;
      return { words: "open", run: () => app.openThread(other, { over: true }) };
    }
    const openable = openableOf(marked, opens);
    return openable && { words: openable.open ? "close" : "open", run: openable.run };
  };

  return {
    key: `linked:${ref.environmentId}:${ref.threadId}`,
    through: () => through,
    title: () => ({ text: thread.get().title, where: "only to read" }),
    places: () => ["linked", "read"],
    hints: () => {
      const act = enter();
      return [
        "page.step",
        ...(act ? [{ id: "page.enter", label: act.words }] : []),
        "page.jump",
        "page.copy",
        "page.back",
      ];
    },
    status: () => {
      const { problem, running, entries } = thread.get();
      if (problem !== null && entries.length > 0)
        return { left: [inked(problem, "woke")], right: [] };
      return { left: running ? [inked("Working", "working")] : [], right: [] };
    },
    foot: () => [quiet(`Read through ${helper()}. Pair with its own machine to write there.`)],
    ticking: () => thread.get().running,
    body: (surface, { focused }) => {
      const { entries, loading, problem } = thread.get();
      if (entries.length === 0) {
        view.nothingDrawn();
        const words = problem ?? (loading ? "Loading" : "Nothing was said here yet.");
        surface.text(3, 1, words, QUIET, surface.width - 4);
        return { above: 0, below: 0 };
      }
      return view.draw(surface, reader, {
        focused,
        news: null,
        asked: [],
        awaySince: null,
        stopped: null,
        find: null,
        onMark: (key) => {
          app.focusPage();
          const again = reader.marked()?.key === key;
          reader.mark(key);
          if (again) enter()?.run();
        },
      });
    },
    moves: {
      step: reader.step,
      turn: reader.turn,
      edge: reader.edge,
      jump: reader.jump,
      enter: () => enter()?.run(),
      copy: () => {
        const entry = reading();
        const text = entry === null ? "" : wordsOf(entry);
        if (text.trim() !== "") app.copy(text, "Text");
      },
    },
    close: () => {
      stop();
      thread.close();
    },
  };
}
