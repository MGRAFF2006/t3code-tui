/**
 * Signing in to an agent of a machine, or installing it there: says what to do next until it is done. What is typed here
 * goes to that machine and is not kept.
 */
import type { SignIn, SignInState } from "../../client/areas/providers/types.ts";
import { bold, inked, paragraph, QUIET } from "../../ui/blocks/text.ts";
import type { Line } from "../../ui/types.ts";
import { browse } from "../browse.ts";
import { row } from "../conversation/rows.ts";
import { wayOut } from "../keys/rules.ts";
import type { App, HintEntry, Page } from "../types.ts";
import type { Agent } from "./steps.ts";
import { createSignInShell } from "./sign-in-shell.ts";
import { hostPlace } from "../place-name.ts";

const KEYS = 9;
const PASTE = { address: "the address the page ends at", code: "the code the page shows" } as const;

export interface SignInPage extends Page {
  readonly state: () => SignInState;
  readonly browse: () => void;
  /** The code or address that is needed somewhere else. */
  readonly copy: () => void;
}

/** An agent, or something else that has a sign-in of the same kind. */
export interface SignInTo {
  readonly host: Agent["host"];
  readonly info: Pick<Agent["info"], "id" | "name" | "program">;
  /** The way there, where the name alone does not say it. */
  readonly with?: string;
}

export function createSignInPage(
  app: App,
  { host, info, with: way }: SignInTo,
  what: "sign in" | "install",
  account: SignIn = app.client.signInAgent(host.environmentId, info.id),
  /** What is said when somebody leaves before it is done. */
  left?: string,
): SignInPage {
  const shell = createSignInShell(app, account);
  let begun = false;
  let over = false;

  const begin = (methodId?: string) =>
    void account.start(methodId).then((result) => {
      if (!result.ok && account.get().message === null) app.fail(result.message);
    });
  const start = () => {
    begun = true;
    const { methods, install } = account.get();
    if (what === "install") {
      let isWanted = false;
      const run = () => {
        isWanted = true;
        void account.install();
      };
      app.open({
        kind: "choose",
        // Without a yes, whatever the way out was, there is nothing on this page.
        closed: () => app.clock.later(0, () => isWanted || app.leave(page)),
        title: `Install ${info.program} on ${host.label}?`,
        ...(install.note !== null && { text: install.note }),
        answers: [
          { key: "y", label: "Install it", run },
          { key: "n", label: "Not now", run: () => {} },
        ],
      });
    } else if (methods.length < 2) begin(methods[0]?.id);
    else
      app.open({
        kind: "choose",
        title: `How to sign in to ${info.name}`,
        answers: methods.slice(0, KEYS).map(({ id, name, explanation, email }, index) => {
          const note = explanation ?? email;
          return {
            key: String(index + 1),
            label: name,
            ...(note !== null && { note }),
            run: () => begin(id),
          };
        }),
      });
  };
  const finish = (words: string) => {
    if (over) return;
    over = true;
    app.leave(page);
    app.say(words);
  };
  const watch = () => {
    const { loading, phase, install } = account.get();
    // Its first question comes when the machine has answered, and only over this page. Enter begins it otherwise.
    if (!loading && !begun && app.page() === page) app.anyway(start);
    else if (what === "install" && install.phase === "done")
      finish(`${info.program} is installed on ${host.label}.`);
    else if (what === "sign in" && begun && phase === "done")
      finish(`Signed in to ${info.name} on ${host.label}.`);
    shell.take();
    app.redraw("data");
  };

  /** Nothing goes on, so Enter begins, or begins again. */
  const isOver = () => {
    const { loading, phase, install } = account.get();
    if (what === "install") return install.phase === "failed";
    return !loading && ["idle", "failed", "cancelled"].includes(phase);
  };

  /** One field after the other. Nothing is sent before the last one. */
  const fill = (values: Readonly<Record<string, string>>): void => {
    const { step } = account.get();
    if (step?.kind !== "form") return;
    const field = step.fields.find(({ name }) => values[name] === undefined);
    if (!field) return;
    const isLast = Object.keys(values).length === step.fields.length - 1;
    app.open({
      kind: "ask",
      title: `${field.label} for ${info.name}`,
      about: `It goes to ${host.label} and is not kept here.`,
      fleeting: true,
      placeholder: field.label,
      secret: field.secret,
      enter: isLast ? "sign in" : "next",
      run: (text) => {
        if (text.trim() === "") return "Something has to stand here.";
        const all = { ...values, [field.name]: text.trim() };
        if (isLast) return app.enter(() => account.enter(all));
        fill(all);
        return null;
      },
    });
  };
  const open = () => {
    const { step } = account.get();
    if (step?.kind === "terminal") shell.type();
    else if (step?.kind === "form") fill({});
    else if (step?.kind === "storage")
      app.open({
        kind: "choose",
        title: "Where the sign-in is kept",
        text: step.question,
        answers: [
          { key: "y", label: "Yes", run: () => void app.act(() => account.allow(true)) },
          { key: "n", label: "No", run: () => void app.act(() => account.allow(false)) },
        ],
      });
    else if (step?.kind === "browser" && step.paste !== null)
      app.open({
        kind: "ask",
        title: `Paste ${PASTE[step.paste]}`,
        placeholder: step.paste === "code" ? "Code" : "http://localhost…",
        secret: true,
        enter: "sign in",
        run: (text) => {
          if (text.trim() === "") return `Paste ${PASTE[step.paste ?? "code"]}.`;
          return app.enter(() => account.paste(text.trim()));
        },
      });
    else if (isOver()) start();
    app.redraw();
  };
  const url = () => {
    const { step } = account.get();
    return step?.kind === "browser" || step?.kind === "code" ? step.url : null;
  };
  /** The words of Enter, where it does something. */
  const enterWords = (): string | null => {
    const { step, phase } = account.get();
    if (step?.kind === "terminal") return "type in it";
    if (step?.kind === "form") return "write";
    if (step?.kind === "storage") return "answer";
    if (step?.kind === "browser" && step.paste !== null) return `paste the ${step.paste}`;
    if (!isOver()) return null;
    return phase === "idle" && what === "sign in" ? "choose" : "try again";
  };

  const lines = (width: number): ReadonlyArray<Line> => {
    const { loading, phase, message, step, install } = account.get();
    const text = (words: string) => paragraph(words, width);
    const gap = row(null, []);
    if (loading) return paragraph(`Asking ${host.label}.`, width, { style: QUIET });
    if (what === "install") {
      const { percent } = install;
      const done = percent === null ? "" : `  ${Math.round(percent)} %`;
      if (install.phase === "failed")
        return paragraph([inked(install.message ?? "It could not be installed.", "failed")], width);
      return install.phase === "running"
        ? paragraph([{ text: install.message ?? "Installing" }, bold(done)], width)
        : [];
    }
    if (phase === "failed")
      return paragraph([inked(message ?? "The sign-in did not work.", "failed")], width);
    if (phase === "idle") return text("Enter chooses how to sign in.");
    if (step === null)
      return paragraph(message ?? (phase === "checking" ? "Checking" : "Starting"), width, {
        style: QUIET,
      });
    const inBrowser =
      step.kind === "code" || (step.kind === "browser" && step.paste === null)
        ? "This goes on by itself once you are done there."
        : null;
    const words = message ?? inBrowser;
    const more = words === null ? [] : [gap, ...paragraph(words, width, { style: QUIET })];
    const link = (address: string) =>
      paragraph([{ text: address, style: { underline: true, link: address } }], width);
    switch (step.kind) {
      case "code":
        return [
          ...text("Open this page, on any device:"),
          ...link(step.url),
          gap,
          ...paragraph([{ text: "And enter this code there:  " }, bold(step.code)], width),
          ...more,
        ];
      case "browser":
        return [
          ...text("Open this page and sign in there:"),
          ...link(step.url),
          ...(step.paste === null
            ? []
            : [gap, ...text(`Then press Enter here and paste ${PASTE[step.paste]}.`)]),
          ...more,
        ];
      case "form":
        return [
          ...text(`${info.name} asks for ${step.fields.map((each) => each.label).join(", ")}.`),
          ...more,
        ];
      case "storage":
        return [...text(step.question), ...more];
      case "terminal":
        return [];
    }
  };

  const stop = account.subscribe(watch);
  const page: SignInPage = {
    key: `sign-in:${host.environmentId}:${info.id}`,
    state: account.get,
    title: () => ({
      text: what === "install" ? `Install ${info.program}` : `Sign in to ${info.name}`,
      where: hostPlace(app, host),
      always: true,
    }),
    places: () => (shell.isTyping() ? ["sign-in:write", "sign-in"] : ["sign-in", "read"]),
    marked: () => ["sign-in"],
    hints: (): ReadonlyArray<HintEntry> => {
      if (shell.isTyping()) return [{ keys: wayOut(app), label: "leave the sign-in program" }];
      const words = enterWords();
      return [
        ...(words === null ? [] : [{ id: "page.enter", label: words }]),
        ...(url() === null ? [] : ["sign-in.browse", "page.copy"]),
        { id: "page.back", label: what === "install" ? "stop" : "cancel" },
      ];
    },
    status: () => ({ left: [], right: [] }),
    body: (surface, view) => {
      const above =
        way === undefined
          ? []
          : [...paragraph(way, surface.width, { style: QUIET }), row(null, [])];
      if (account.get().step?.kind === "terminal") return shell.draw(surface, view.active);
      [...above, ...lines(surface.width)]
        .slice(0, surface.height)
        .forEach((line, y) => surface.line(y + (surface.height > 12 ? 1 : 0), line));
      surface.selectable({ x: 0, y: 0, width: surface.width, height: surface.height });
      return { above: 0, below: 0 };
    },
    shell: { typing: shell.isTyping, send: shell.send },
    moves: { enter: open, copy: () => page.copy() },
    browse: () => {
      const address = url();
      if (address === null) return;
      void account.opened();
      browse(app, address);
    },
    copy: () => {
      const { step } = account.get();
      if (step?.kind === "code") app.copy(step.code, "Code");
      else if (step?.kind === "browser") {
        void account.opened();
        app.copy(step.url, "Address");
      }
    },
    close: () => {
      const { phase, install } = account.get();
      if (!over && left !== undefined) app.say(left);
      stop();
      shell.close();
      const isOn = phase === "starting" || phase === "waiting" || phase === "checking";
      const ending =
        install.phase === "running"
          ? account.cancelInstall()
          : isOn && !over
            ? account.cancel()
            : Promise.resolve();
      void ending.finally(() => account.close());
    },
  };
  // The page has to be there before it can ask something or leave.
  app.clock.later(0, () => {
    if (!begun) watch();
  });
  return page;
}
