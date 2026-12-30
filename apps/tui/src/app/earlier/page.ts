/** Conversations people had with an agent before T3, by folder, to take over as threads. */
import type { EarlierFolder } from "../../client/areas/earlier/types.ts";
import type { Host } from "../../client/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { whenBack } from "../back.ts";
import { confirmed } from "../confirm.ts";
import { age, count } from "../format.ts";
import { createList } from "../list.ts";
import { connectedHosts } from "../machine-list.ts";
import { shortFolder } from "../terminal/list.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { hostPlace } from "../place-name.ts";

const KNOWN = "fold:known";

export interface EarlierPage extends Page {
  readonly folder: () => EarlierFolder | null;
  readonly tick: () => void;
  readonly take: () => void;
  readonly lookAgain: () => void;
  readonly canSwitch: () => boolean;
  readonly switchHost: () => void;
}

export function createEarlierPage(app: App, start: Host): EarlierPage {
  let host = start;
  let folders: ReadonlyArray<EarlierFolder> = [];
  let isCut = false;
  let problem: string | null = null;
  /** Another number after each look, so that an answer about another machine is not shown. */
  let look = 0;
  let looking = false;
  let isOpen = true;
  /** Another machine can be shown meanwhile, with a folder of the same path. */
  let taking: { readonly at: Host; readonly path: string } | null = null;
  const ticked = new Set<string>();

  const read = () => {
    const mine = (look += 1);
    looking = true;
    problem = null;
    app.redraw();
    void app.client.earlierSessions(host.environmentId).then((answer) => {
      if (mine !== look) return;
      looking = false;
      if (answer.ok) {
        ({ folders, cut: isCut } = answer);
      } else problem = answer.message;
      app.redraw("data");
    });
  };
  const isShown = (at: Host) => at.environmentId === host.environmentId;
  const isKnown = ({ projectId }: EarlierFolder) => projectId !== null;
  const folder = () => folders.find(({ path }) => path === list.mark()) ?? null;
  const rowOf = (one: EarlierFolder): Item => {
    const { path, title, agents, conversations, lastAt } = one;
    const isTaken = path === taking?.path && isShown(taking.at);
    return {
      kind: "row",
      key: path,
      icon: isTaken ? icon("working") : ticked.has(path) ? icon("done") : null,
      title,
      tone: "normal",
      columns: [
        quiet(agents.join(", ")),
        isTaken ? { text: "taking over" } : { text: count(conversations, "conversation") },
        quiet(lastAt === null ? "" : age(lastAt, app.clock.now())),
      ],
    };
  };
  const items = (): ReadonlyArray<Item> => {
    if (problem !== null) return [{ kind: "heading", text: problem }];
    const known = folders.filter(isKnown);
    return [
      ...folders.filter((one) => !isKnown(one)).map(rowOf),
      ...(known.length > 0
        ? [
            {
              kind: "fold" as const,
              key: KNOWN,
              label: `${count(known.length, "folder")} with a project in T3 already`,
              open: isOpen,
            },
            ...(isOpen ? known.map(rowOf) : []),
          ]
        : []),
      ...(isCut
        ? [{ kind: "heading" as const, text: "There may be more. T3 looked at the newest." }]
        : []),
    ];
  };

  /** One after the other: each can take a minute, and one that fails does not stop the next. `at` is where they lie. */
  const takeAll = async (at: Host, all: ReadonlyArray<EarlierFolder>) => {
    let [taken, skipped] = [0, 0];
    const failed: Array<string> = [];
    for (const { path, title } of all) {
      taking = { at, path };
      app.redraw();
      const answer = await app.client.takeOverEarlier(at.environmentId, path);
      if (answer.ok) {
        taken += answer.taken;
        skipped += answer.skipped;
        if (isShown(at)) ticked.delete(path);
      } else failed.push(all.length > 1 ? `${title}: ${answer.message}` : answer.message);
    }
    taking = null;
    if (isShown(at)) read();
    const words =
      taken + skipped === 0
        ? "All of them are threads already."
        : `${taken} taken over${skipped === 0 ? "" : `, ${skipped} ${skipped === 1 ? "was" : "were"} empty or here already`}${isShown(at) ? "" : ` on ${at.label}`}.`;
    if (failed.length > 0) app.fail([...(taken > 0 ? [words] : []), ...failed].join(" "));
    else app.say(words);
  };
  const take = () => {
    const at = host;
    const now = folder();
    const all = ticked.size > 0 ? folders.filter(({ path }) => ticked.has(path)) : now ? [now] : [];
    if (taking !== null) {
      app.say("It is still taking some over.");
      return;
    }
    if (all.length === 0) return;
    const conversations = all.reduce((sum, one) => sum + one.conversations, 0);
    const agents = [...new Set(all.flatMap((one) => one.agents))];
    const made = all.filter(({ projectId }) => projectId === null).length;
    const [only] = all;
    confirmed(
      app,
      `Take over ${count(conversations, "conversation")}?`,
      [
        all.length === 1
          ? `They become threads in ${only!.title}${made === 1 ? ", a new project for this folder" : ""}.`
          : `They become threads in ${all.length} projects${made > 0 ? `, ${made} of them new` : ""}.`,
        ...(made < all.length ? ["Those that are threads already stay as they are."] : []),
        `${agents.join(" and ")} ${agents.length === 1 ? "keeps its own copy" : "keep their own copies"}.`,
        "There is no undo, only deleting them in the list.",
      ].join(" "),
      "Take them over",
      () => void app.busy("Taking over", takeAll(at, all)),
    );
  };

  let stop = whenBack(app, start.environmentId, read);
  const page: EarlierPage = {
    key: "earlier",
    folder,
    tick: () => {
      const now = folder();
      if (!now) return;
      if (!ticked.delete(now.path)) ticked.add(now.path);
      app.redraw();
    },
    take,
    lookAgain: read,
    canSwitch: () =>
      connectedHosts(app).some(({ environmentId }) => environmentId !== host.environmentId),
    switchHost: () =>
      app.open({
        kind: "pick",
        title: "Earlier sessions of",
        placeholder: "A machine",
        enter: "show",
        rows: (query) =>
          connectedHosts(app)
            .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
            .map((each) => ({
              key: each.environmentId,
              title: each.label,
              bold: each.environmentId === host.environmentId,
              run: () => {
                host = each;
                folders = [];
                ticked.clear();
                list.anew();
                stop();
                stop = whenBack(app, each.environmentId, read);
                read();
              },
            })),
      }),
    title: () => ({ text: "Earlier sessions", where: hostPlace(app, host), always: true }),
    places: () => ["earlier", "read"],
    marked: () => (folder() ? ["earlier"] : []),
    hints: (): ReadonlyArray<HintEntry> => {
      const now = folder();
      return [
        "page.step",
        ...(list.mark() === null
          ? []
          : [
              {
                id: "page.enter",
                label: list.mark() === KNOWN ? (isOpen ? "close" : "open") : "take over",
              },
            ]),
        ...(now ? ["earlier.tick"] : []),
        "earlier.host",
        "page.back",
      ];
    },
    status: () => ({
      left: looking
        ? [quiet(`Looking through ${host.label}`)]
        : ticked.size > 0
          ? [quiet(`${ticked.size} ticked`)]
          : [],
      right: folders.length > 0 ? [quiet(count(folders.length, "folder"))] : [],
    }),
    ticking: () => looking || taking !== null,
    body: (surface, view) => list.body(surface, view),
    foot: () => {
      const now = folder();
      if (!now) return list.mark() === KNOWN ? [quiet("Enter opens or closes this part")] : [];
      return [
        { text: shortFolder(now.path) },
        quiet(
          isKnown(now)
            ? "   Those that are not here yet go into its project."
            : "   A project is made for them.",
        ),
      ];
    },
    get moves() {
      return {
        ...list.moves,
        copy: () => {
          const now = folder();
          if (now) app.copy(now.path, "Folder");
        },
      };
    },
    close: () => {
      look += 1;
      stop();
    },
  };
  const list = createList(app, {
    id: "earlier",
    columns: 3,
    items,
    empty: () =>
      looking
        ? `Looking through what the agents of ${host.label} kept. This takes some seconds.`
        : `Nobody had conversations with an agent on ${host.label} outside of T3.`,
    enter: () => {
      if (list.mark() === KNOWN) {
        isOpen = !isOpen;
        app.redraw();
      } else take();
    },
  });
  read();
  return page;
}

export function openEarlier(app: App): void {
  const environmentId = app.target()?.ref.environmentId;
  const hosts = connectedHosts(app);
  const host = hosts.find((each) => each.environmentId === environmentId) ?? hosts[0];
  if (host) app.push(createEarlierPage(app, host));
}
