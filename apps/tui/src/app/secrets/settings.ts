/** Where a machine reads secrets from, as a part of its settings. */
import type { SecretSource } from "../../client/areas/secrets/types.ts";
import type { Host } from "../../client/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { confirmed, SILENT } from "../confirm.ts";
import type { Setting } from "../preferences/types.ts";
import type { App } from "../types.ts";
import { halfForm, startOver } from "../half-written.ts";
import { secretsOf, whyNoSource } from "./ask.ts";

const GROUP = "Secrets";
const TERMS = ["secret", "1password", "op://", "keys"];

function openSource(app: App, { environmentId, label: host }: Host, source: SecretSource | null) {
  const secrets = secretsOf(app, environmentId);
  const half = halfForm(app, `secrets:${environmentId}:${source?.id ?? ""}`, {
    label: source?.label ?? "",
    account: source?.account ?? "",
  });
  const ask = (
    title: string,
    text: string,
    placeholder: string,
    about: string,
    use: (text: string) => void,
  ) =>
    app.open({
      kind: "ask",
      title,
      text,
      placeholder,
      about,
      enter: "keep",
      run: (typed) => {
        if (typed.trim() === "") return "Something has to stand here.";
        use(typed.trim());
        app.redraw();
        return null;
      },
    });
  const tryIt = (id: string, example: string) =>
    app.open({
      kind: "ask",
      title: `Try ${source?.label ?? "it"}`,
      about: `${host} reads this secret once and says only whether that worked. 1Password may ask for a finger there.`,
      placeholder: example,
      enter: "try",
      run: (typed) => {
        const reference = typed.trim();
        if (reference === "") return `Write a reference like ${example}.`;
        return app.enter(() => secrets.check(id, reference), {
          busy: `Reading from ${source?.label ?? "it"}`,
          say: "It works.",
        });
      },
    });
  const save = async () => {
    const { label, account } = half.get();
    const done = await app.act(() => secrets.save(source?.id ?? null, { label, account }), {
      say: `${host} reads from ${label} now.`,
      busy: `Keeping ${label || "it"}`,
      inForm: true,
    });
    if (!done) return;
    half.clear();
    app.closeSheets();
  };
  app.open({
    kind: "form",
    title: source?.label ?? `1Password for ${host}`,
    rows: () => [
      {
        ...formRow("label", "Name", half.get().label || "not written yet"),
        writes: true,
        run: () =>
          ask(
            "Name",
            half.get().label,
            "Club",
            "What it is called where a secret is chosen.",
            (next) => {
              half.set({ label: next });
            },
          ),
      },
      {
        ...formRow("account", "Account", half.get().account || "not written yet"),
        writes: true,
        run: () =>
          ask(
            "Account",
            half.get().account,
            "my.1password.eu",
            "Its short name, its sign-in address or its id, as `op --account` takes it.",
            (next) => {
              half.set({ account: next });
            },
          ),
      },
      ...(source === null
        ? []
        : [
            {
              ...formRow("try", "Try it", "reads one secret and says whether that works"),
              run: () => tryIt(source.id, source.example),
            },
            {
              ...formRow("used", "Used by", source.usedBy.join(", ") || "nothing yet"),
              run: () => app.say(source.usedBy.join(", ") || "Nothing reads from it yet."),
            },
          ]),
      ...startOver(app, half),
      { ...formAction("save", "Save"), run: () => void save() },
    ],
  });
}

function removeSource(app: App, { environmentId, label: host }: Host, source: SecretSource): void {
  const { usedBy, label } = source;
  confirmed(
    app,
    `Remove ${label} from ${host}?`,
    usedBy.length === 0
      ? "Nothing reads from it."
      : `These lose what they read from there: ${usedBy.join(", ")}.`,
    "Remove it",
    () =>
      void app.act(() => secretsOf(app, environmentId).remove(source.id), {
        say: `${label} is removed.`,
      }),
  );
}

export function secretSettings(app: App, host: Host): ReadonlyArray<Setting> {
  const { loading, unavailable, locked, sources } = secretsOf(app, host.environmentId).get();
  if (loading) return [];
  const why = whyNoSource(app, host.environmentId);
  const add: Setting = {
    id: "secrets.add",
    group: GROUP,
    name: "Add 1Password",
    terms: TERMS,
    value: "",
    about: "Then a key can stay in 1Password, and this machine reads it when it is needed.",
    changed: false,
    usual: "",
    locked,
    change: { kind: "open", run: () => openSource(app, host, null) },
    reset: () => {},
  };
  if (unavailable !== null && sources.length === 0)
    return [
      {
        ...add,
        id: "secrets.none",
        name: "Secrets",
        value: "typed ones only",
        about: "",
        locked: why === null ? unavailable : `${why}.`,
      },
    ];
  return [
    ...sources.map((source): Setting => {
      const isKnown = source.account !== null;
      return {
        id: `secrets.${source.id}`,
        group: GROUP,
        name: source.label,
        terms: TERMS,
        value: source.kind,
        about: `${source.account ?? "This program does not know its kind and can only remove it"}. ${
          source.usedBy.length === 0
            ? "Nothing reads from it yet."
            : `For ${source.usedBy.join(", ")}.`
        }`,
        changed: true,
        usual: "not there",
        away: "remove it",
        locked,
        change: {
          kind: "open",
          run: () =>
            isKnown
              ? openSource(app, host, source)
              : app.fail("This program does not know its kind. x removes it."),
        },
        reset: () => {
          removeSource(app, host, source);
          return SILENT;
        },
      };
    }),
    ...(unavailable === null ? [add] : []),
  ];
}
