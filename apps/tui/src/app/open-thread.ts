/** Opens what was named on the command line, a thread, a link or a folder, as soon as it is known. */
import type { Overview } from "../client/types.ts";
import { createNewThread } from "./new-thread/page.ts";
import { projectOfFolder } from "./new-thread/project.ts";
import { addFolder } from "./projects/add.ts";
import { isPromptLink, openPromptLink } from "./prompt-links/open.ts";
import { shortFolder } from "./terminal/list.ts";
import type { App } from "./types.ts";
import { asAnswer } from "../origin.ts";

/** The row whose ID this is, or whose ID the link ends with. */
export function findThread({ threads }: Overview, wanted: string) {
  let text = wanted;
  try {
    text = decodeURIComponent(wanted);
  } catch {
    // Taken as it is.
  }
  const parts = new Set(text.split(/[/?#&=]/u));
  return threads.find(({ ref }) => parts.has(ref.threadId)) ?? null;
}

/** The address with the one-use code in a link that adds a machine, also in the one T3's apps make of it. */
export function pairingAddress(link: string): string | null {
  const outer = URL.canParse(link) ? new URL(link) : null;
  const isApp = outer !== null && /^t3code(?:-[a-z]+)?:$/u.test(outer.protocol);
  const address = isApp && outer.host === "pair" ? outer.searchParams.get("pairingUrl") : link;
  if (address === null || !/^https?:/iu.test(address) || !URL.canParse(address)) return null;
  const { pathname, hash, searchParams } = new URL(address);
  return /\/pair\/?$/u.test(pathname) && (hash.includes("token=") || searchParams.has("token"))
    ? address
    : null;
}

export function openWhenKnown(app: App, wanted: string): void {
  const pairing = pairingAddress(wanted);
  if (pairing !== null) return askToPair(app, pairing);
  if (isPromptLink(wanted)) return openLinkWhenConnected(app, wanted);
  let stop = () => {};
  const isHere = app.here();
  const look = () => {
    const row = findThread(app.overview(), wanted);
    if (!row && app.overview().freshness !== "live") return;
    // Opening it changes the overview, which would call this again without end.
    stop();
    if (row) {
      if (isHere(`“${row.title}” is here by now. ^K opens it.`)) app.openThread(row.ref);
    } else app.fail("No connected machine has this thread. ^K finds the others.");
  };
  stop = app.client.overview.subscribe(asAnswer(look));
  look();
}

/** Any page of the web can hold such a link, so a person says yes first. */
const askToPair = (app: App, address: string) =>
  app.open({
    kind: "choose",
    title: `Connect to ${new URL(address).host}?`,
    text: "This link adds a machine. Its threads then show here, and what you send there runs there.",
    answers: [
      {
        key: "y",
        label: "Connect",
        run: () =>
          void app.act(() => app.busy("Pairing", app.client.pair(address)), {
            say: "Paired. This machine is remembered.",
          }),
      },
      { key: "n", label: "Leave it", run: () => {} },
    ],
  });

/** A new thread in the project of a folder of this computer. */
export function openFolder(app: App, folder: string): void {
  let stop = () => {};
  const isHere = app.here();
  const look = () => {
    const { freshness, hosts, projects, threads } = app.overview();
    const local = hosts.find((host) => host.local);
    if (freshness !== "live" || local?.phase !== "connected") return;
    stop();
    const { environmentId } = local;
    const found = projectOfFolder(
      {
        projects: projects.filter((each) => each.environmentId === environmentId),
        threads: threads.filter(({ ref }) => ref.environmentId === environmentId),
      },
      folder,
    );
    if (!isHere(`^N begins a thread in ${shortFolder(folder)}.`)) return;
    if (found) return app.push(createNewThread(app, { folder, ...found }));
    app.open({
      kind: "choose",
      title: `Add ${shortFolder(folder)} as a project?`,
      text: "No project of this computer has this folder.",
      answers: [
        {
          key: "y",
          label: "Add it",
          run: () =>
            addFolder(app, environmentId, folder, (project) =>
              app.push(createNewThread(app, { folder, project })),
            ),
        },
        { key: "n", label: "Leave it", run: () => {} },
      ],
    });
  };
  stop = app.client.overview.subscribe(asAnswer(look));
  look();
}

/** The projects have to be there first, or none would have the repository. */
function openLinkWhenConnected(app: App, link: string): void {
  let stop = () => {};
  const isHere = app.here();
  const look = () => {
    if (app.overview().freshness !== "live") return;
    stop();
    if (isHere("The link can be opened by now. Paste it into ^K.")) void openPromptLink(app, link);
  };
  stop = app.client.overview.subscribe(asAnswer(look));
  look();
}
