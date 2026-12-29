import type { Action } from "../types.ts";
import { askForLink, createConnectPage } from "./page.ts";

export const connectActions: ReadonlyArray<Action> = [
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
