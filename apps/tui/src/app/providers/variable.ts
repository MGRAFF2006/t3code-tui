/** One variable of an agent as a form. A secret that is typed goes to the machine and is forgotten with the form. */
import type {
  AgentSettings,
  AgentVariable,
  NewSecret,
} from "../../client/areas/agent-settings/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { confirmed } from "../confirm.ts";
import { askSecret, DOTS, secretWords } from "../secrets/ask.ts";
import type { App } from "../types.ts";
import type { Agent } from "./steps.ts";

const AGAIN = "type the value again to change this";

export function openVariable(
  app: App,
  { host: { environmentId } }: Agent,
  live: AgentSettings,
  before: AgentVariable | null,
): void {
  let name = before?.name ?? "";
  let secret = before?.secret ?? false;
  let to: NewSecret | undefined;
  /** T3 has no way to read a kept secret, so it cannot take it along. */
  const isBound = () => before?.secret === true && to === undefined;
  const words = () => {
    if (to === undefined)
      return before === null
        ? "not written yet"
        : before.secret
          ? secretWords(app, environmentId, before.now)
          : secret
            ? DOTS
            : before.value || "empty";
    if ("source" in to) return secretWords(app, environmentId, { kind: "reference", ...to });
    return secret ? DOTS : to.value || "empty";
  };
  const askName = () =>
    app.open({
      kind: "ask",
      title: "Name of the variable",
      text: name,
      placeholder: "HTTPS_PROXY",
      enter: "keep",
      run: (typed) => {
        if (!/^[A-Za-z_]\w*$/u.test(typed.trim()))
          return "Letters, digits and _, not beginning with a digit.";
        name = typed.trim();
        app.redraw();
        return null;
      },
    });
  const askValue = () => {
    const keep = (next: NewSecret) => {
      to = next;
      app.redraw();
    };
    if (secret) {
      askSecret(app, { environmentId, name: name || "It", takesReference: true, take: keep });
      return;
    }
    const now = to !== undefined && "value" in to ? to.value : (before?.value ?? "");
    app.open({
      kind: "ask",
      title: name || "Value",
      fleeting: true,
      text: now,
      placeholder: "Its value",
      enter: "keep",
      run: (typed) => {
        keep({ value: typed.trim() });
        return null;
      },
    });
  };
  const save = async () => {
    if (name === "") {
      app.fail("It needs a name.");
      return;
    }
    if (secret && to === undefined && before === null) {
      app.fail("A secret one has to be typed.");
      return;
    }
    const value = to ?? (before === null ? { value: "" } : undefined);
    const done = await app.act(
      () =>
        live.setVariable(before?.name ?? null, {
          name,
          secret,
          ...(value !== undefined && { to: value }),
        }),
      {
        say: `${name} is kept. It counts from the next turn.`,
        busy: `Keeping ${name}`,
        inForm: true,
      },
    );
    if (done) app.closeSheets();
  };
  app.open({
    kind: "form",
    title: before?.name ?? "New variable",
    rows: () => [
      {
        ...formRow("name", "Name", name || "not written yet", isBound() ? AGAIN : undefined),
        run: () => {
          if (isBound()) app.fail("Type the value again first. A kept secret cannot move.");
          else askName();
        },
      },
      {
        ...formRow(
          "secret",
          "Secret",
          secret ? "yes" : "no",
          isBound() ? AGAIN : secret ? "it is never shown again" : "everybody here can read it",
        ),
        run: () => {
          if (isBound()) {
            app.fail("Type the value again first. A kept secret cannot become readable.");
            return;
          }
          secret = !secret;
          // What was typed readable may become hidden. The way back would show it.
          if (!secret) to = undefined;
          app.redraw();
        },
      },
      { ...formRow("value", "Value", words()), run: askValue },
      { ...formAction("save", "Save"), acts: true, run: () => void save() },
    ],
  });
}

export function removeVariable(
  app: App,
  live: AgentSettings,
  { name, secret, value }: AgentVariable,
): void {
  const run = () =>
    void app.act(() => live.removeVariable(name), {
      say: `${name} is removed.`,
      ...(!secret && {
        undo: () => live.setVariable(null, { name, secret: false, to: { value } }),
      }),
    });
  if (!secret) run();
  else
    confirmed(
      app,
      `Remove ${name}?`,
      "Nobody can bring the secret back. It would have to be typed again.",
      "Remove it",
      run,
    );
}
