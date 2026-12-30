/** The web address that starts a task: who may call it, and what was sent to it. */
import type { WebhookDelivery } from "../../client/areas/schedule/types.ts";
import { icon, SYMBOLS } from "../../ui/icons.ts";
import { bold, paragraph, quiet } from "../../ui/blocks/text.ts";
import type { Line } from "../../ui/types.ts";
import { row } from "../conversation/rows.ts";
import { age, count } from "../format.ts";
import type { App } from "../types.ts";
import { tasksOf } from "./known.ts";
import type { Task } from "./page.ts";

/** Headers and prefix of the only sender most people have. */
const GITHUB = { header: "x-hub-signature-256", encoding: "hex", prefix: "sha256=" } as const;

export function newAddress(app: App, { host, task }: Task): void {
  app.open({
    kind: "choose",
    title: `A new address for “${task.title}”?`,
    text: "The old one stops working at once. Whoever calls it has to get the new one.",
    answers: [
      {
        key: "y",
        label: "Make a new one",
        run: () =>
          void app
            .act(() => tasksOf(app, host.environmentId).newToken(task.id), {
              busy: "Asking for it",
            })
            .then((ok) => {
              if (ok) app.say("The address is new. m copies it.");
            }),
      },
      { key: "n", label: "Keep the old one", run: () => {} },
    ],
  });
}

/** Who can start it now, in words. */
export function callersOf({ schedule }: Task["task"]): string {
  if (schedule.type !== "webhook") return "";
  const { signature } = schedule;
  if (signature === null) return "everybody who knows the address";
  return signature.header.toLowerCase() === GITHUB.header
    ? "requests signed like those of GitHub"
    : `requests signed in ${signature.header}`;
}

export function setSignature(app: App, { host, task }: Task): void {
  const { schedule } = task;
  if (schedule.type !== "webhook") return;
  const { signature } = schedule;
  const isGithub = signature?.header.toLowerCase() === GITHUB.header;
  const mark = (signed: boolean) =>
    (signed ? isGithub : signature === null) ? `  ${SYMBOLS.done}` : "";
  const tasks = tasksOf(app, host.environmentId);
  app.open({
    kind: "choose",
    title: "Who may start it",
    text: `Now: ${callersOf(task)}. A signature proves who sent a request. Without one the address is enough.`,
    answers: [
      {
        key: "1",
        label: `Only requests signed like those of GitHub${mark(true)}`,
        note: GITHUB.header,
        run: () =>
          app.open({
            kind: "ask",
            title: "Secret of the signature",
            about: `The same as in the settings of the webhook there. It goes to ${host.label} and is not shown again.`,
            placeholder: "Secret",
            secret: true,
            enter: "keep",
            run: (text) => {
              if (text.trim() === "") return "Write the secret.";
              return app.enter(
                () =>
                  tasks.change(task.id, {
                    schedule: { ...schedule, signature: { ...GITHUB, secret: text.trim() } },
                  }),
                { say: "Requests have to be signed now." },
              );
            },
          }),
      },
      {
        key: "2",
        label: `Everybody who knows the address${mark(false)}`,
        run: () =>
          void app.act(
            () => tasks.change(task.id, { schedule: { ...schedule, signature: null } }),
            { say: "The address is enough now." },
          ),
      },
    ],
  });
}

async function openDelivery(
  app: App,
  { host, task }: Task,
  { id }: WebhookDelivery,
): Promise<void> {
  const tasks = tasksOf(app, host.environmentId);
  const isHere = app.here();
  const found = await app.busy("Reading the request", tasks.delivery(task.id, id));
  if (!found.ok) {
    app.fail(found.message);
    return;
  }
  if (!isHere("You went on before the requests came.")) return;
  const { delivery } = found;
  const part = (name: string, text: string, width: number): ReadonlyArray<Line> =>
    text === ""
      ? []
      : [
          row(null, []),
          row(null, [bold(name)]),
          ...text.split("\n").flatMap((line) => paragraph(line, width)),
        ];
  app.open({
    kind: "text",
    title: delivery.outcome,
    status: "",
    foot: () => "",
    keys: [{ key: "c", label: "copy the body", run: () => app.copy(delivery.body, "Body") }],
    lines: (width) => [
      ...paragraph(
        [delivery.method, count(delivery.bytes, "byte"), delivery.problem]
          .filter((each) => each !== null)
          .join(", "),
        width,
      ),
      ...part("Address behind the ?", delivery.query, width),
      ...part(delivery.truncated ? "Body, its beginning" : "Body", delivery.body, width),
      ...part("What the agent got", delivery.prompt ?? "", width),
      ...part(
        "Headers",
        Object.entries(delivery.headers)
          .map(([name, value]) => `${name}: ${value}`)
          .join("\n"),
        width,
      ),
    ],
  });
}

export async function openDeliveries(app: App, about: Task): Promise<void> {
  const { host, task } = about;
  const tasks = tasksOf(app, host.environmentId);
  const isHere = app.here();
  const found = await app.busy("Reading the requests", tasks.deliveries(task.id));
  if (!found.ok) {
    app.fail(found.message);
    return;
  }
  const { deliveries } = found;
  if (deliveries.length === 0) {
    app.say("Nobody has called the address yet.");
    return;
  }
  if (!isHere("You went on before the requests came.")) return;
  app.open({
    kind: "pick",
    title: `Requests to “${task.title}”`,
    placeholder: "Type to filter",
    enter: "read",
    rows: (query) =>
      deliveries
        .filter(({ outcome }) => outcome.toLowerCase().includes(query.trim().toLowerCase()))
        .map((each) => ({
          key: each.id,
          icon: each.problem !== null ? icon("failed") : each.ran ? icon("done") : quiet(" "),
          title: each.outcome,
          note: each.problem ?? undefined,
          right: age(each.at, app.clock.now()),
          run: () => void openDelivery(app, about, each),
        })),
  });
}
