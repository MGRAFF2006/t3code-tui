/** "Connect a machine": what is known first, then the hosts of the SSH settings, then a link. */
import type { KnownMachine } from "../../client/areas/known/types.ts";
import type { App } from "../types.ts";
import { knownBy, knownIn, noteWork } from "./known.ts";
import { askForLink } from "./page.ts";
import { connectHost, connectKnown } from "./setup.ts";

const addressOf = ({ name, ways }: KnownMachine): string => {
  const ssh = ways.find((way) => way.kind === "ssh");
  return ssh?.kind === "ssh" && ways[0]?.kind === "ssh" && ssh.address !== name ? ssh.address : "";
};

export function openConnect(app: App): void {
  const known = knownIn(app);
  known.refresh();
  const stop = known.subscribe(() => app.redraw("data"));
  app.open({
    kind: "pick",
    title: "Connect a machine",
    placeholder: "A name, or user@host",
    enter: "connect",
    best: true,
    total: () => known.get().machines.length + 1,
    rows: (query) => {
      const typed = query.trim();
      const words = typed.toLowerCase().split(/\s+/u);
      const fits = (text: string) => words.every((word) => text.toLowerCase().includes(word));
      const { machines } = known.get();
      const found = machines.filter((machine) =>
        fits(`${machine.name} ${addressOf(machine)} ${knownBy(machine)}`),
      );
      const isNew =
        typed !== "" && !/\s|:\/\//u.test(typed) && !machines.some(({ name }) => name === typed);
      // Its words are no name of a machine, although each could be one.
      const isLink = /^(?:(?:by )?a )?link$|^(?:t3 )?pair$/u.test(typed.toLowerCase());
      const link = [
        {
          key: "link",
          title: "By a link",
          note: "`t3 pair` prints it there",
          run: () => askForLink(app, () => noteWork(app)),
        },
      ];
      return [
        ...found.map((machine) => ({
          key: machine.id,
          title: machine.name,
          note: addressOf(machine),
          right: knownBy(machine),
          run: () => connectKnown(app, machine),
        })),
        ...(/^https?:\/\//u.test(typed)
          ? [
              {
                key: "pair",
                title: "Pair with this link",
                run: () => askForLink(app, () => noteWork(app), typed),
              },
            ]
          : []),
        ...(isLink ? link : []),
        ...(isNew && (found.length === 0 || typed.includes("@"))
          ? [{ key: "typed", title: typed, right: "over SSH", run: () => connectHost(app, typed) }]
          : []),
        ...(!isLink && fits("by a link t3 pair") ? link : []),
      ];
    },
    closed: stop,
  });
}
