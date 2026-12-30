/** A repository that is only here gets a place on a forge. */
import type { PublishHost } from "../../client/areas/git/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import type { App } from "../types.ts";
import type { Repository } from "./repository.ts";

/** The name that was asked for last, until a forge took it. */
const asked = new WeakMap<App, Map<string, string>>();

export async function openPublish(
  app: App,
  name: string,
  repository: Repository,
  close: () => void,
): Promise<void> {
  const isHere = app.here();
  const found = await app.busy("Looking for your accounts", repository.git.hosts());
  if (!found.ok || found.hosts.length === 0) {
    app.fail(found.ok ? "No forge is set up on that machine." : found.message);
    close();
    return;
  }
  if (!isHere("You went on before your accounts were known, so nothing was published.")) {
    close();
    return;
  }
  const { hosts } = found;
  let host: PublishHost = hosts.find((each) => each.unavailable === null) ?? hosts[0]!;
  const names = asked.get(app) ?? new Map<string, string>();
  asked.set(app, names);
  let target = names.get(name) ?? (host.account ? `${host.account}/${name}` : name);
  let visibility: "private" | "public" = "private";
  let publishing = false;
  app.open({
    kind: "form",
    title: "Publish repository",
    closed: () => {
      if (!publishing) close();
    },
    rows: () => [
      {
        ...formRow("host", "Where", host.label, host.unavailable ?? host.account ?? undefined),
        run: () => {
          host = hosts[(hosts.indexOf(host) + 1) % hosts.length]!;
          const own = target.split("/").at(-1)!;
          target = host.account ? `${host.account}/${own}` : own;
          app.redraw();
        },
      },
      {
        ...formRow("name", "Name", target),
        run: () =>
          app.open({
            kind: "ask",
            title: "Name on the forge",
            placeholder: "owner/name",
            text: target,
            enter: "keep",
            run: (text) => {
              if (!/^[^\s/]+\/[^\s/]+$/u.test(text.trim()))
                return "It needs an owner and a name: owner/name";
              target = text.trim();
              names.set(name, target);
              return null;
            },
          }),
      },
      {
        ...formRow(
          "visibility",
          "Who sees it",
          visibility === "private" ? "only you" : "everybody",
        ),
        run: () => {
          visibility = visibility === "private" ? "public" : "private";
          app.redraw();
        },
      },
      {
        ...formAction("go", `Publish to ${host.label}, ${visibility}`),
        disabled: host.unavailable,
        run: () => {
          publishing = true;
          app.closeSheets();
          void repository
            .run("Publishing", (git) =>
              git.publish({ host: host.id, repository: target, visibility }),
            )
            .then((done) => {
              if (done.ok) names.delete(name);
            })
            .finally(close);
        },
      },
    ],
  });
}
