import type { Action } from "../types.ts";
import { askForLink, createConnectPage } from "./page.ts";
import { openConnect } from "./sheet.ts";

export const connectActions: ReadonlyArray<Action> = [
  {
    id: "connect.machine",
    name: "Connect a machine",
    terms: ["add", "pair", "ssh", "environment", "remote", "server", "host", "link"],
    keys: ["a"],
    asksAtOnce: true,
    where: ["list"],
    hint: "connect",
    help: "connect a machine",
    run: openConnect,
  },
  {
    id: "connect.open",
    name: "Connect",
    terms: ["sign in", "machine", "environment", "server"],
    run: (app) => app.push(createConnectPage(app, null)),
  },
  {
    id: "connect.pair",
    name: "Pair with a machine",
    terms: ["link", "remote", "environment"],
    run: (app) => askForLink(app, () => {}),
  },
];
