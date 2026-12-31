/** Turns the thread into what is drawn, and only again when something in it changed. */
import type { OpenThread, ThreadHandle, ThreadRef } from "../../client/types.ts";
import type { Seen } from "../../ui/blocks/reading.ts";
import { formula } from "../../ui/text/formula.ts";
import type { Surface } from "../../ui/types.ts";
import type { App } from "../types.ts";
import type { KnownAgents } from "./agents.ts";
import { arrange, type ArrangeOptions, type Item } from "./arrange.ts";
import type { BlockContext } from "./block-context.ts";
import { isShortened } from "./call-blocks.ts";
import { pictureIn } from "./message-blocks.ts";
import type { Refused } from "./refused.ts";
import type { Pictures } from "./pictures.ts";
import type { Opens } from "./opens.ts";
import type { News } from "./news.ts";
import { createParts, type ItemPart } from "./parts.ts";
import type { Reader } from "./reader.ts";

const SLOW_MS = 300;

export interface Shown {
  readonly news: News | null;
  readonly asked: ReadonlyArray<string>;
  /** Since when the machine is away. What ran then has no later time that anybody knows. */
  readonly awaySince: number | null;
  readonly stopped: ArrangeOptions["stopped"];
}

export interface View {
  /** Brings the reader up to what the thread holds now, without waiting for the next frame. */
  readonly sync: (reader: Reader, options: Shown) => void;
  readonly draw: (
    surface: Surface,
    reader: Reader,
    options: Shown & {
      readonly focused: boolean;
      readonly find: Parameters<Reader["draw"]>[2]["find"];
      readonly onMark: (key: string) => void;
    },
  ) => Seen;
  /** The last frame showed the newest line, so everything up to it was there to be read. */
  readonly endWasDrawn: () => boolean;
  /** Rows above the screen in the last frame. */
  readonly above: () => number;
  readonly nothingDrawn: () => void;
}

export function createView(input: {
  readonly app: App;
  readonly handle: Pick<ThreadHandle, "get">;
  readonly ref: ThreadRef;
  readonly opens: Opens;
  readonly agents: KnownAgents;
  readonly pictures: Pictures;
  readonly refused: Refused;
  readonly isReading: () => boolean;
}): View {
  const { app, handle, ref, opens, agents, pictures, refused, isReading } = input;
  const partsOf = createParts();
  let arranged: {
    readonly by: string;
    readonly of: OpenThread["entries"];
    readonly items: ReadonlyArray<Item>;
  } | null = null;
  let kept: {
    readonly items: ReadonlyArray<Item>;
    readonly by: string;
    readonly parts: ReadonlyArray<ItemPart>;
  } | null = null;
  let endSeen = false;
  let above = 0;
  let room = 1;
  let context!: BlockContext;
  let loadingSince: number | null = null;

  const folder = () => {
    const id = app.rowOf(ref)?.projectId;
    return (
      app
        .overview()
        .projects.find(
          (project) => project.environmentId === ref.environmentId && project.id === id,
        )?.path ?? null
    );
  };

  const items = ({ news, asked, stopped }: Shown) => {
    const { entries, loadingEarlier, canRetryTurn, parent, freshStarts } = handle.get();
    // T3 does not call an agent running that the provider runs by itself.
    const running = handle.get().running || (parent?.readOnly === true && entries.some(isRunning));
    const failed = canRetryTurn || (!running && app.rowOf(ref)?.status === "failed");
    if (!loadingEarlier) loadingSince = null;
    else if (loadingSince === null) {
      loadingSince = app.clock.now();
      app.clock.later(SLOW_MS, () => app.redraw("data"));
    }
    const slow = loadingSince !== null && app.clock.now() - loadingSince >= SLOW_MS;
    const shown = app.settings().toolCalls;
    const by = `${shown}:${running}:${failed}:${slow}:${news?.since}:${opens.changes()}:${stopped?.to}:${asked.join("\n")}`;
    if (arranged?.of !== entries || arranged.by !== by)
      arranged = {
        by,
        of: entries,
        items: arrange(entries, {
          running,
          failed,
          news,
          loadingEarlier: slow,
          freshStarts,
          asked,
          stopped,
          agentsOpen: opens.agentsOpen,
          calls: (runId) => (opens.isTurnOpen(entries, runId) ? "all" : shown),
        }),
      };
    return arranged.items;
  };

  const partsNow = (shownNow: Shown): ReadonlyArray<ItemPart> => {
    const { news, awaySince } = shownNow;
    const now = awaySince ?? app.clock.now();
    const shown = items(shownNow);
    const moves = handle.get().running || handle.get().entries.some(isRunning);
    const { formulas, clock } = app.settings();
    const inUnicode = formulas === "unicode" && app.capabilities().unicode;
    const by = `${inUnicode}:${clock}:${app.settings().plain}:${opens.changes()}:${agents.version()}:${pictures.version()}:${refused.version()}:${room}:${isReading()}:${awaySince}:${handle.get().requests.length}:${moves ? Math.floor(now / 1_000) : ""}:${news === null ? "" : Math.floor(now / 60_000)}`;
    if (kept?.items !== shown || kept.by !== by) {
      for (const item of shown) {
        if (item.kind === "agents") agents.want();
        if (item.kind !== "entry") continue;
        const { entry } = item;
        const more = entry.kind === "plan" || ("more" in entry && entry.more);
        const isAnswer = entry.kind === "notice" && entry.level === "info";
        if (
          more &&
          (isAnswer || opens.level(entry) > 0 || (entry.kind === "tool" && isShortened(entry)))
        )
          opens.want(entry);
      }
      const diffPage = app.table.find("page.diff");
      context = {
        now,
        clock,
        isPlain: app.settings().plain,
        isReading: isReading(),
        opens,
        machine: app.rowOf(ref)?.hostLabel ?? "The machine",
        waiting: handle.get().requests.length > 0,
        folder: folder(),
        diffKey: diffPage ? app.table.keyOf(diffPage) : null,
        agentOf: agents.find,
        refused,
        pictures,
        room,
        formula: inUnicode ? formula : undefined,
      };
      kept = {
        items: shown,
        by,
        parts: partsOf(shown, context),
      };
    }
    return kept.parts;
  };

  return {
    sync: (reader, options) => reader.take(partsNow(options)),
    draw: (surface, reader, options) => {
      const { focused, find, onMark } = options;
      room = surface.height;
      const parts = partsNow(options);
      const seen = reader.draw(surface, parts, {
        focused,
        find,
        onMark,
        pictureOf: (item) => pictureIn(item, context, surface.width),
      });
      endSeen = seen.below === 0;
      above = seen.above;
      return seen;
    },
    endWasDrawn: () => endSeen,
    above: () => above,
    nothingDrawn: () => {
      endSeen = false;
      above = 0;
    },
  };
}

const isRunning = (entry: OpenThread["entries"][number]) =>
  "endedAt" in entry && entry.endedAt === null;
