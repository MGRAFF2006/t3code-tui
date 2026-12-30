/** Asks for a secret the same way everywhere: typed, or out of a source of the machine. It is never shown and never kept here. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { KeptSecret, NewSecret } from "../../client/areas/agent-settings/types.ts";
import { keptOpen } from "../kept-open.ts";
import type { App, PickRow } from "../types.ts";

export const DOTS = "••••";

export const secretsOf = keptOpen((app, environmentId) => app.client.secrets(environmentId));

const hostName = (app: App, environmentId: EnvironmentId) =>
  app.overview().hosts.find((host) => host.environmentId === environmentId)?.label ??
  "this machine";

/** Why the machine reads none from elsewhere, in few words. null when it does. */
export function whyNoSource(app: App, environmentId: EnvironmentId): string | null {
  const { loading, unavailable, sources } = secretsOf(app, environmentId).get();
  const host = hostName(app, environmentId);
  if (loading) return `asking ${host}`;
  if (unavailable !== null) return `T3 on ${host} was started without secret sources`;
  return sources.some(({ account }) => account !== null)
    ? null
    : `${host} reads from no source yet`;
}

/** What a secret is now, without saying it. */
export function secretWords(app: App, environmentId: EnvironmentId, now: KeptSecret): string {
  if (now.kind !== "reference") return now.kind === "stored" ? DOTS : "none";
  const { sources } = secretsOf(app, environmentId).get();
  return `from ${sources.find(({ id }) => id === now.source)?.label ?? now.source}`;
}

/** `GITHUB_TOKEN` is a name, `API key` is what it is. */
const whereFrom = (name: string) =>
  `Where does ${/^(?:[A-Z][A-Z0-9_]*|It)$/u.test(name) ? name.replace(/^It$/u, "it") : `the ${name}`} come from?`;

/** Which secret of a source is meant. What `take` comes back with is why it was refused; the text stays in the line then. */
export function askReference(
  app: App,
  environmentId: EnvironmentId,
  name: string,
  take: (source: string, reference: string) => Promise<string | null>,
): void {
  const sources = secretsOf(app, environmentId)
    .get()
    .sources.filter(({ account }) => account !== null);
  const refer = ({ id, label, example }: (typeof sources)[number]) =>
    app.open({
      kind: "ask",
      title: `${name} from ${label}`,
      about: `${hostName(app, environmentId)} reads it there. This program never sees it.`,
      placeholder: example,
      enter: "send",
      run: (typed) => {
        const reference = typed.trim();
        if (reference === "") return `Write where it is, like ${example}.`;
        return take(id, reference);
      },
    });
  const [only, ...others] = sources;
  if (!only) return;
  if (others.length === 0) refer(only);
  else
    app.open({
      kind: "pick",
      title: whereFrom(name),
      placeholder: "Type to filter",
      rows: (query) =>
        sources
          .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
          .map((source) => ({
            key: source.id,
            title: `From ${source.label}`,
            note: source.kind,
            run: () => refer(source),
          })),
    });
}

export interface SecretQuestion {
  readonly environmentId: EnvironmentId;
  /** `API key`, or the name of a variable. */
  readonly name: string;
  /** What becomes of it, where it is not simply kept. */
  readonly about?: string;
  /** Only some may name a secret of a source. */
  readonly takesReference: boolean;
  /** Stands beside `Type it`, such as what a token must be allowed. */
  readonly typed?: string | undefined;
  /** Other ways to one, below. */
  readonly more?: ReadonlyArray<PickRow>;
  /** Comes back with why it was refused. The line stays then, with what was typed still hidden. */
  readonly take: (secret: NewSecret) => void | Promise<string | null>;
}

export function askSecret(app: App, question: SecretQuestion): void {
  const { environmentId, name, takesReference, take } = question;
  const secrets = secretsOf(app, environmentId);
  const host = hostName(app, environmentId);
  const type = () =>
    app.open({
      kind: "ask",
      title: name === "token" ? "Token" : name,
      about: question.about ?? `It is kept on ${host} and never shown again.`,
      placeholder: "Type or paste it",
      secret: true,
      enter: "keep",
      run: (text) => {
        if (text.trim() === "") return "Something has to stand here.";
        return take({ value: text.trim() }) ?? null;
      },
    });
  const refer = (source: string, label: string, example: string) =>
    app.open({
      kind: "ask",
      title: `${name} from ${label}`,
      about: `${host} reads it once to see whether that works. 1Password may ask for a finger there.`,
      placeholder: example,
      enter: "try and keep",
      run: (typed) => {
        const reference = typed.trim();
        if (reference === "") return `Write where it is, like ${example}.`;
        return app
          .enter(() => secrets.check(source, reference), { busy: `Reading from ${label}` })
          .then((refused) => refused ?? take({ source, reference }) ?? null);
      },
    });
  if (!takesReference) {
    type();
    return;
  }
  app.open({
    kind: "pick",
    title: whereFrom(name),
    placeholder: "Type to filter",
    rows: (query) => {
      const none = whyNoSource(app, environmentId);
      const rows: ReadonlyArray<PickRow> = [
        {
          key: "type",
          title: "Type it",
          note: question.typed ?? `kept on ${host}, never shown again`,
          run: type,
        },
        ...(none === null
          ? secrets
              .get()
              .sources.filter(({ account }) => account !== null)
              .map(({ id, label, kind, example }) => ({
                key: id,
                title: `From ${label}`,
                note: kind,
                run: () => refer(id, label, example),
              }))
          : [{ key: "none", title: "From 1Password", disabled: none, run: () => {} }]),
        ...(question.more ?? []),
      ];
      const typed = query.trim().toLowerCase();
      return rows.filter(({ title }) => title.toLowerCase().includes(typed));
    },
  });
}
