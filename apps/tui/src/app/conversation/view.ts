/** Turns the thread into what is drawn, and only again when something in it changed. */
import type { OpenThread, ThreadHandle, ThreadRef } from "../../client/types.ts";
import type { Seen } from "../../ui/blocks/reading.ts";
import type { Surface } from "../../ui/types.ts";
import type { App } from "../types.ts";
import type { KnownAgents } from "./agents.ts";
import { arrange, type Item } from "./arrange.ts";
import { isShortened } from "./blocks.ts";
import type { Opens } from "./opens.ts";
import { createParts, type ItemPart } from "./parts.ts";
import type { Reader } from "./reader.ts";

const SLOW_MS = 300;

export interface View {
  readonly items: (newSince: number | null, asked: ReadonlyArray<string>) => ReadonlyArray<Item>;
  readonly draw: (
    surface: Surface,
    reader: Reader,
    options: {
      readonly focused: boolean;
      readonly newSince: number | null;
      readonly asked: ReadonlyArray<string>;
      readonly away: boolean;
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
  readonly handle: ThreadHandle;
  readonly ref: ThreadRef;
  readonly opens: Opens;
  readonly agents: KnownAgents;
}): View {
  const { app, handle, ref, opens, agents } = input;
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

  const items: View["items"] = (newSince, asked) => {
    const { entries, running, loadingEarlier } = handle.get();
    if (!loadingEarlier) loadingSince = null;
    else if (loadingSince === null) {
      loadingSince = app.clock.now();
      app.clock.later(SLOW_MS, () => app.redraw("data"));
    }
    const slow = loadingSince !== null && app.clock.now() - loadingSince >= SLOW_MS;
    const by = `${running}:${slow}:${newSince}:${opens.changes()}:${asked.join("\n")}`;
    if (arranged?.of !== entries || arranged.by !== by)
      arranged = {
        by,
        of: entries,
        items: arrange(entries, {
          running,
          newSince,
          loadingEarlier: slow,
          asked,
          agentsOpen: opens.agentsOpen,
        }),
      };
    return arranged.items;
  };

  return {
    items,
    draw: (surface, reader, { focused, newSince, asked, away, find, onMark }) => {
      const now = app.clock.now();
      const shown = items(newSince, asked);
      const moves = handle.get().running || handle.get().entries.some(isRunning);
      const by = `${opens.changes()}:${agents.version()}:${away}:${handle.get().requests.length}:${moves ? Math.floor(now / 1_000) : ""}:${newSince === null ? "" : Math.floor(now / 60_000)}`;
      if (kept?.items !== shown || kept.by !== by) {
        for (const item of shown) {
          if (item.kind === "agents") agents.want();
          if (item.kind !== "entry") continue;
          const { entry } = item;
          const more = entry.kind === "plan" || ("more" in entry && entry.more);
          if (more && (opens.level(entry) > 0 || (entry.kind === "tool" && isShortened(entry))))
            opens.want(entry);
        }
        const diffPage = app.table.find("page.diff");
        kept = {
          items: shown,
          by,
          parts: partsOf(shown, {
            now,
            opens,
            away,
            waiting: handle.get().requests.length > 0,
            folder: folder(),
            diffKey: diffPage ? app.table.keyOf(diffPage) : null,
            modelOf: (entry) => agents.find(entry)?.model ?? "",
          }),
        };
      }
      const seen = reader.draw(surface, kept.parts, { focused, find, onMark });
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
