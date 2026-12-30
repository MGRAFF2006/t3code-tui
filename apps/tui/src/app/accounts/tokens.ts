/** What counts before an account: a token, and T3's own app. */
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { formAction } from "../../ui/blocks/sheet.ts";
import { browse } from "../browse.ts";
import { confirmed } from "../confirm.ts";
import { createSignInPage } from "../providers/sign-in-page.ts";
import { askSecret } from "../secrets/ask.ts";
import type { Desk } from "./desk.ts";
import { accountAt } from "./known.ts";

/** Opens the page of the forge that makes a token. */
const makeToken = ({ app, live, forge }: Desk, host: string) =>
  void live.tokenPage(forge.kind, host).then((url) => {
    if (url === null) app.fail(`${host} has no such page.`);
    else browse(app, url, "Come back here with the token.");
  });

export function askToken(desk: Desk, host: string): void {
  const { app, at, live, forge } = desk;
  askSecret(app, {
    environmentId: at.environmentId,
    name: "token",
    takesReference: true,
    typed: forge.token === null ? undefined : `needs ${forge.token.needs}`,
    more: [
      {
        key: "make",
        title: "Make one",
        note: "opens the page for it in the browser",
        run: () => makeToken(desk, host),
      },
    ],
    take: (secret) =>
      app.enter(() => live.setLogin(forge.kind, host, secret), {
        say: `The token for ${host} is kept. It counts before every account.`,
        busy: "Keeping the token",
      }),
  });
}

export function askOtherHost(desk: Desk): void {
  desk.app.open({
    kind: "ask",
    title: "Token for which address?",
    placeholder: "git.example.com",
    enter: "next",
    run: (typed) => {
      const text = typed.trim().toLowerCase();
      const host = URL.canParse(text) ? new URL(text).host : text;
      if (!/^(?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?$/u.test(host))
        return "Write a name with a dot, like git.example.com, or localhost.";
      askToken(desk, host);
      return null;
    },
  });
}

export function takeAwayToken({ app, live, forge, program }: Desk, host: string): void {
  const then = forge.hosts.find((one) => one.host === host);
  const account = then && accountAt(then);
  confirmed(
    app,
    `Take the token for ${host} away?`,
    `${
      forge.app?.signedIn === true && forge.app.host === host
        ? "Without it T3 uses its app."
        : account
          ? `Without it T3 uses ${account} from ${program}.`
          : `Without it nobody is signed in to ${host}.`
    } ${forge.name} itself still knows it.`,
    "Take it away",
    () =>
      void app.act(() => live.setLogin(forge.kind, host, null), {
        say: `The token for ${host} is gone.`,
      }),
  );
}

export function openApp(desk: Desk): void {
  const { app, at, live, forge } = desk;
  const t3 = forge.app;
  if (t3 === null) return;
  if (!t3.signedIn) {
    app.push(
      createSignInPage(
        app,
        {
          host: at,
          info: {
            id: "forge" as ProviderInstanceId,
            name: forge.name,
            program: t3.name,
          },
          with: "with T3's app",
        },
        "sign in",
        app.client.signInForge(at.environmentId, forge.kind),
      ),
    );
    return;
  }
  app.open({
    kind: "form",
    title: `${t3.name} on ${t3.host}`,
    rows: () => [
      {
        ...formAction("install", "Let it into an organization"),
        acts: false,
        note: "in the browser",
        run: () => browse(app, t3.installPage),
      },
      {
        ...formAction("manage", "Take it back"),
        acts: false,
        note: "in the browser",
        run: () => browse(app, t3.managePage),
      },
      {
        ...formAction("out", "Sign out"),
        run: () => {
          app.closeSheets();
          void app.act(() => live.signOutApp(forge.kind), {
            say: `${at.label} is signed out of ${t3.name}.`,
          });
        },
      },
    ],
  });
}
