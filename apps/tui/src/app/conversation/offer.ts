/** An agent wants to link another machine, or to go on there. Nothing happens without the person. */
import type {
  HandOffTarget,
  LinkAccess,
  LinkTarget,
  Offer,
  OfferAnswer,
} from "../../client/areas/links/types.ts";
import { paragraph, QUIET } from "../../ui/blocks/text.ts";
import type { Line } from "../../ui/types.ts";
import { ACCESS } from "../environments/links.ts";
import { matching } from "../matching.ts";
import { shortFolder } from "../terminal/list.ts";
import type { App } from "../types.ts";
import type { AskedOffer, Choice } from "./request-types.ts";
import type { Desk } from "./types.ts";

export const askedOffer = (offer: Offer): AskedOffer => ({ kind: "offer", id: offer.id, offer });

const labelOf = (app: App, id: string | null) =>
  app.overview().hosts.find(({ environmentId }) => environmentId === id)?.label ?? null;
const hostOf = (address: string) => (URL.canParse(address) ? new URL(address).hostname : address);

/** Where it wants to go, as far as that is known. */
const nameOf = (app: App, offer: Offer) =>
  offer.kind === "link" && offer.address !== null
    ? hostOf(offer.address)
    : labelOf(app, offer.suggested);

export const offerTitle = (app: App, offer: Offer): string => {
  const name = nameOf(app, offer) ?? "another machine";
  return offer.kind === "link" ? `Link ${name}` : `Go on at ${name}`;
};

export const offerChoices = (app: App, offer: Offer): ReadonlyArray<Choice> => {
  const name = nameOf(app, offer);
  if (offer.kind === "move")
    return [
      { key: "n", label: "Keep the thread here" },
      {
        key: "y",
        label: "Choose where it goes on",
        note: name ? `it suggests ${name}` : undefined,
      },
    ];
  return [
    { key: "n", label: "Do not link it" },
    { key: "y", label: "Choose what agents may do there", note: name ?? undefined },
  ];
};

export function offerLines(offer: Offer, width: number): ReadonlyArray<Line> {
  if (offer.kind === "move")
    return [
      ...paragraph(
        "The conversation and the code would go there, also what is not committed. The copy here takes no more messages.",
        width,
      ),
      ...(offer.prompt ? paragraph(`It would go on with: ${offer.prompt}`, width) : []),
    ];
  return [
    ...paragraph(offer.reason, width),
    ...(offer.address === null
      ? []
      : paragraph(
          `It names ${offer.address}. Only a code from there can link it. Anybody can claim an address.`,
          width,
          { style: QUIET },
        )),
  ];
}

const answer = ({ app, ref }: Desk, { id }: Offer, given: OfferAnswer, say: string) =>
  app.act(() => app.client.answerOffer(ref, id, given), { say, busy: "Sending your answer" });

function chooseAccess(
  desk: Desk,
  offer: Offer,
  name: string,
  target: LinkTarget,
  /** The code was refused. */
  again: () => void = () => {},
): void {
  const suggested = offer.kind === "link" ? offer.access : null;
  desk.app.open({
    kind: "choose",
    title: `What may agents here do on ${name}?`,
    answers: ACCESS.map(([access, words, note]: readonly [LinkAccess, string, string], index) => ({
      key: String(index + 1),
      label: words.padEnd(18),
      note: access === suggested ? `${note}, as the agent asks` : note,
      run: () => {
        const isHere = desk.app.here();
        void answer(
          desk,
          offer,
          { type: "link", target, access },
          `Linked with ${name}: ${words}.`,
        ).then((ok) => {
          if (!ok && desk.app.isFree() && isHere()) again();
        });
      },
    })),
  });
}

function acceptLink(desk: Desk, offer: Extract<Offer, { kind: "link" }>): void {
  const { app, ref } = desk;
  const { address } = offer;
  if (address !== null) {
    app.open({
      kind: "ask",
      title: `Code for ${hostOf(address)}`,
      about: "Run `t3 pair` there. The code works once.",
      placeholder: "The code it printed",
      secret: true,
      enter: "go on",
      run: (code) => {
        if (code.trim() === "") return "Without a code that machine lets nobody in.";
        queueMicrotask(() =>
          chooseAccess(desk, offer, hostOf(address), { address, code: code.trim() }, () =>
            acceptLink(desk, offer),
          ),
        );
        return null;
      },
    });
    return;
  }
  const suggested = labelOf(app, offer.suggested);
  if (suggested !== null && offer.suggested !== null) {
    chooseAccess(desk, offer, suggested, { environmentId: offer.suggested });
    return;
  }
  app.open({
    kind: "pick",
    title: "Link which machine?",
    placeholder: "Type to filter",
    enter: "choose",
    empty: "This terminal knows no other machine. ^K “Pair with a machine” connects one.",
    rows: (query) =>
      matching(
        app.overview().hosts.filter(({ environmentId }) => environmentId !== ref.environmentId),
        query,
        ({ label }) => [label],
      ).map(({ environmentId, label }) => ({
        key: environmentId,
        title: label,
        run: () => chooseAccess(desk, offer, label, { environmentId }),
      })),
  });
}

async function acceptMove(desk: Desk, offer: Extract<Offer, { kind: "move" }>): Promise<void> {
  const { app, ref } = desk;
  const isHere = app.here();
  const found = await app.busy("Asking the linked machines", app.client.handOffTargets(ref));
  if (!found.ok) return app.fail(found.message);
  if (!isHere("Nothing was moved, because you went on. The offer still waits.")) return;
  const go = ({ environmentId, label }: HandOffTarget, projectId?: OfferProject) =>
    answer(
      desk,
      offer,
      { type: "move", environmentId, ...(projectId === undefined ? {} : { projectId }) },
      `${label} has the thread, or takes it when this turn ends.`,
    );
  const chooseProject = (target: HandOffTarget) => {
    if (target.projects === null) return go(target);
    const { projects } = target;
    app.open({
      kind: "pick",
      title: `Which project on ${target.label}?`,
      placeholder: "Type to filter",
      enter: "move it there",
      rows: (query) =>
        matching(projects, query, ({ title, path }) => [title, path]).map(
          ({ id, title, path }) => ({
            key: id,
            title,
            note: shortFolder(path),
            run: () => go(target, id),
          }),
        ),
    });
  };
  // What the agent suggests stands first, but nothing is chosen for the person.
  const targets = found.targets.toSorted(
    (one, other) =>
      Number(other.environmentId === offer.suggested) -
      Number(one.environmentId === offer.suggested),
  );
  app.open({
    kind: "pick",
    title: "Go on at which machine?",
    placeholder: "Type to filter",
    enter: "move it there",
    empty: "This machine is linked to no other one. ^K “Environments”, then m, links it.",
    rows: (query) =>
      matching(targets, query, ({ label }) => [label]).map((target) => ({
        key: target.environmentId,
        title: target.label,
        ...(target.environmentId === offer.suggested && { note: "suggested by the agent" }),
        disabled: target.blocked,
        run: () => chooseProject(target),
      })),
  });
}
type OfferProject = NonNullable<Extract<OfferAnswer, { type: "move" }>["projectId"]>;

/** Declining needs no more questions, everything else asks further. */
export function answerOffer(desk: Desk, offer: Offer, accepts: boolean): void {
  if (!accepts)
    void answer(
      desk,
      offer,
      { type: "decline" },
      offer.kind === "link" ? "Not linked." : "The thread stays here.",
    );
  else if (offer.kind === "link") acceptLink(desk, offer);
  else void acceptMove(desk, offer);
}
