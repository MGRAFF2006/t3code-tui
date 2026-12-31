/** The requests of a thread and of its subagents, and what an answer to each of them does. */
import { askReference, secretsOf, whyNoSource } from "../secrets/ask.ts";
import type { ThreadHandle } from "../../client/types.ts";
import { createDiff } from "../../ui/text/diff.ts";
import type { Block } from "../../ui/types.ts";
import { browse } from "../browse.ts";
import { PERMISSIONS } from "../options/groups.ts";
import type { App } from "../types.ts";
import type { Children } from "./children.ts";
import { isUnknown, lookAtFiles } from "./guest.ts";
import { answerOffer, askedOffer, offerChoices, offerTitle } from "./offer.ts";
import type { Desk } from "./types.ts";
import type { KeptAnswers } from "./kept.ts";
import type { Pictures } from "./pictures.ts";
import type { Refused } from "./refused.ts";
import { createRequests } from "./request.ts";
import type { Asked, Decision, Requests } from "./request-types.ts";

const ANSWERING = "Sending your answer";

const SAID: Partial<Record<Decision["id"], string>> = {
  accept: "Allowed once.",
  acceptForSession: "Allowed for this session.",
  decline: "Declined.",
};
const saidAs = ({ id, label, project }: Decision, title: string) =>
  project
    ? `Allowed in ${title} from now on. ^K “Without asking” takes it back.`
    : (SAID[id] ?? `${label}.`);

export interface Answering {
  readonly requests: Requests;
  /** The thread a request belongs to: this one, or a subagent's. */
  readonly handleOf: (request: { readonly id: string }) => ThreadHandle;
  /** When it came on the screen here. */
  readonly appearedAt: (id: string) => number;
  /** The same, but null when it already waited as the thread was opened. */
  readonly cameAt: (id: string) => number | null;
  /** After every change of the thread. `isOpen`: it was on the screen before. */
  readonly take: (isOpen: boolean) => void;
  /** What the requests say, so that the conversation does not repeat it. */
  readonly texts: () => ReadonlyArray<string>;
}

export function createAnswering(input: {
  readonly app: App;
  readonly handle: ThreadHandle;
  readonly children: Children;
  readonly pictures: Pictures;
  readonly refused: Refused;
  readonly changed: () => void;
  readonly closed: () => string | null;
  readonly implemented: () => void;
  readonly planReady: () => boolean;
  readonly desk: () => Desk;
  readonly write: (text: string) => void;
  readonly kept: KeptAnswers;
}): Answering {
  const { app, handle, children, pictures, refused, changed } = input;
  const { clock } = app;
  /** When each request came on the screen. `live`: the thread was already open. */
  const arrivals = new Map<string, { readonly at: number; readonly live: boolean }>();

  const handleOf = (request: { readonly id: string }) => children.of(request.id)?.handle ?? handle;
  /** Another window of the same person, or the browser, can be faster. */
  const unlessAnswered = async (
    request: { readonly id: string },
    work: () => ReturnType<typeof handle.decide>,
  ): ReturnType<typeof handle.decide> => {
    const from = handleOf(request);
    const result = await work();
    const { requests: open, guests = [] } = from.get();
    const isGone = ![...open, ...guests].some(({ id }) => id === request.id);
    return !result.ok &&
      (isGone || result.message.includes(request.id) || /already answered/iu.test(result.message))
      ? { ok: false, message: "Already answered in another window." }
      : result;
  };
  const appearedAt = (id: string) => arrivals.get(id)?.at ?? clock.now();
  const changes = new Map<string, Block | "loading" | null>();
  const readChange = (request: Asked) => {
    if (request.kind !== "approval" || request.about !== "file-change" || changes.has(request.id))
      return;
    changes.set(request.id, "loading");
    void handleOf(request)
      .proposedChange(request.id)
      .then((found) => {
        const patch = found.ok ? found.patch : null;
        changes.set(
          request.id,
          patch === null ? null : createDiff(request.id, patch, { split: false }),
        );
        changed();
      });
  };
  const requests = createRequests({
    change: ({ id }) => changes.get(id) ?? null,
    from: ({ id }) => children.of(id)?.label ?? null,
    now: clock.now,
    later: clock.later,
    redraw: () => app.redraw(),
    fail: app.fail,
    closed: input.closed,
    isHiding: () => app.settings().broadcast,
    write: input.write,
    kept: input.kept,
    decide: async (request, decision) => {
      const isChild = children.of(request.id) !== null;
      const done = await app.act(
        () => unlessAnswered(request, () => handleOf(request).decide(request.id, decision.id)),
        {
          say: saidAs(decision, input.desk().row()?.projectTitle ?? "this project"),
          busy: ANSWERING,
        },
      );
      if (done && decision.id === "decline" && !isChild)
        refused.add(request, "", appearedAt(request.id));
      return done;
    },
    answer: (request, answers) =>
      app.act(() => unlessAnswered(request, () => handleOf(request).answer(request.id, answers)), {
        say: "Answered.",
        busy: ANSWERING,
      }),
    guest: (request, answer) =>
      app.act(
        () =>
          unlessAnswered(request, () =>
            answer === "send" ? handle.sendGuest(request.id) : handle.dismissGuest(request.id),
          ),
        {
          say: answer === "send" ? `Sent with ${request.name}'s name.` : "Dismissed.",
          busy: ANSWERING,
        },
      ),
    offer: {
      choices: (offer) => offerChoices(app, offer),
      title: (offer) => offerTitle(app, offer),
      answer: (offer, accepts) => answerOffer(input.desk(), offer, accepts),
    },
    lookAtFiles: ({ attachments }) => lookAtFiles(app, attachments, pictures.view),
    permissions: () => {
      const { runtimeMode } = handle.get().settings;
      return { words: PERMISSIONS[runtimeMode], asks: runtimeMode === "approval-required" };
    },
    browse: () => browse(app, handle.get().webUrl),
    secret: (request, values) =>
      app.act(
        () =>
          values === null
            ? handleOf(request).declineSecret(request.id)
            : handleOf(request).answerSecret(request.id, values),
        {
          say: values === null ? "Declined." : "Sent. It is stored nowhere here.",
          busy: ANSWERING,
        },
      ),
    fromSource: {
      possible: ({ fields }) =>
        fields.length === 1 &&
        secretsOf(app, input.desk().ref.environmentId).get().answersRequests &&
        whyNoSource(app, input.desk().ref.environmentId) === null,
      ask: (request) =>
        askReference(app, input.desk().ref.environmentId, request.label, (source, reference) =>
          app.enter(
            () =>
              unlessAnswered(request, () =>
                handleOf(request).answerSecretFrom(request.id, source, reference),
              ),
            { say: "Sent. The agent has it now.", busy: ANSWERING },
          ),
        ),
    },
    report: (request, answer) =>
      app.act(() => handleOf(request).answerFeedback(request.id, answer), {
        say: answer === "decline" ? "Nothing was sent." : "Sent to the T3 team.",
        busy: ANSWERING,
      }),
    dismiss: (request) =>
      app.act(() => unlessAnswered(request, () => handleOf(request).dismiss(request.id)), {
        say: "Dismissed.",
        busy: ANSWERING,
      }),
    implement: async (plan, at) => {
      const before = handle.get().settings.interactionMode;
      const work = async () => {
        // Otherwise the thread would plan again instead of doing it.
        if (at === "here" && before === "plan") {
          const built = await handle.setInteractionMode("default");
          if (!built.ok) return built;
        }
        const started = await handle.implementPlan(plan.planId, at);
        if (!started.ok && at === "here" && before === "plan")
          await handle.setInteractionMode("plan");
        return started;
      };
      const isHere = app.here();
      const started = await app.busy("Starting", work());
      if (!started.ok) app.fail(started.message);
      else if (at === "new thread") {
        if (isHere("The new thread works on the plan. It stands in the list."))
          app.openThread(started.ref);
      } else if (isHere()) input.implemented();
      return started.ok;
    },
  });

  const asked = (): ReadonlyArray<Asked> => {
    const thread = handle.get();
    const guests = [...thread.offers.map(askedOffer), ...(thread.guests ?? [])];
    // A secret comes first: whoever sees the word starts to type.
    const all = [...thread.requests, ...children.requests()].toSorted(
      (one, other) => Number(other.kind === "secret") - Number(one.kind === "secret"),
    );
    if (all.length > 0 || thread.running || !input.planReady()) return [...all, ...guests];
    const plan = thread.entries.findLast((entry) => entry.kind === "plan");
    return plan?.kind === "plan"
      ? [{ kind: "plan", id: plan.key, planId: plan.planId, title: plan.title }, ...guests]
      : guests;
  };

  const requestTexts = () =>
    handle
      .get()
      .requests.flatMap((request) =>
        request.kind === "question"
          ? request.questions.map(({ text }) => text)
          : request.kind === "approval"
            ? [request.detail ?? "", request.title, request.reason ?? ""].filter(Boolean)
            : isUnknown(request)
              ? []
              : [request.kind === "secret" ? request.label : request.title],
      );

  return {
    requests,
    handleOf,
    appearedAt,
    cameAt: (id) => {
      const came = arrivals.get(id);
      return came?.live ? came.at : null;
    },
    take: (isOpen) => {
      const all = asked();
      for (const { id } of all)
        if (!arrivals.has(id)) arrivals.set(id, { at: clock.now(), live: isOpen });
      requests.update(all);
      all.forEach(readChange);
    },
    texts: requestTexts,
  };
}
