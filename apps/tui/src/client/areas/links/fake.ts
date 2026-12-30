import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Host, ThreadRef } from "../../types.ts";
import type { HandOff, LinkArea, LinksState, Offer } from "./types.ts";

const SERVER = EnvironmentId.make("fake-linked-server");

/** What a fake thread shows of offers and moves. */
export interface FakeOffers {
  readonly offers: ReadonlyArray<Offer>;
  readonly handOff: HandOff | null;
}
export const NO_OFFERS: FakeOffers = { offers: [], handOff: null };

export interface LinkControls {
  /** The agent asks for a link, or to move the thread. */
  readonly offer: (ref: ThreadRef, offer: Offer) => void;
  readonly handOffState: (ref: ThreadRef, handOff: HandOff | null) => void;
}

/** One link to a server that expires soon. A thread moves in two steps, each as long as the wanted latency. */
export function fakeLinks(
  simulation: Simulation,
  hosts: () => ReadonlyArray<Host>,
  now: number,
  thread: (ref: ThreadRef, change: (offers: FakeOffers) => FakeOffers) => FakeOffers | null,
): { readonly area: LinkArea; readonly controls: LinkControls } {
  const states = new Map<EnvironmentId, Source<LinksState>>();
  const stateOf = (environmentId: EnvironmentId) => {
    const state =
      states.get(environmentId) ??
      createSignal<LinksState>({
        loading: false,
        problem: null,
        unavailable: null,
        links: [
          {
            environmentId: SERVER,
            label: "homelab",
            access: "approval-required",
            state: "works",
            note: "Expires in 3 days. Link it again to renew.",
            addresses: ["https://homelab.example.ts.net"],
            expiresAt: now + 3 * 86_400_000,
          },
        ],
        choices: hosts()
          .filter((host) => host.environmentId !== environmentId)
          .map(({ environmentId: id, label, phase }) => ({
            environmentId: id,
            label,
            linked: false,
            ready: phase === "connected",
            why: phase === "connected" ? null : `${label} is not connected.`,
          })),
      });
    states.set(environmentId, state);
    return state;
  };
  const ok = { ok: true as const };
  const labelOf = (id: EnvironmentId) =>
    id === SERVER ? "homelab" : (hosts().find((host) => host.environmentId === id)?.label ?? "");
  const move = async (ref: ThreadRef, environmentId: EnvironmentId) => {
    const machine = labelOf(environmentId);
    const show = (handOff: HandOff | null) => void thread(ref, (now) => ({ ...now, handOff }));
    show({ state: "moving", machine, ref: null, problem: null });
    const result = await simulation.act("handOff", ref.environmentId, () => ok);
    show(
      result.ok
        ? { state: "moved", machine, ref: { ...ref, environmentId }, problem: null }
        : { state: "failed", machine, ref: null, problem: result.message },
    );
    return result;
  };
  const link = (
    environmentId: EnvironmentId,
    target: Parameters<ReturnType<LinkArea["machineLinks"]>["link"]>[0],
    access: LinksState["links"][number]["access"],
  ) => {
    if ("address" in target && (target.address.trim() === "" || target.code.trim() === ""))
      return fail("Enter the address and the code.");
    const id = "address" in target ? EnvironmentId.make(target.address) : target.environmentId;
    const state = stateOf(environmentId);
    state.set({
      ...state.get(),
      links: [
        ...state.get().links.filter((one) => one.environmentId !== id),
        {
          environmentId: id,
          label: "address" in target ? target.address : labelOf(id),
          access,
          state: "works",
          note: null,
          addresses: ["address" in target ? target.address : "http://192.168.178.31:3773"],
          expiresAt: now + 90 * 86_400_000,
        },
      ],
      choices: state
        .get()
        .choices.map((one) => (one.environmentId === id ? { ...one, linked: true } : one)),
    });
    return ok;
  };
  return {
    controls: {
      offer: (ref, offer) =>
        void thread(ref, (now) => ({ ...now, offers: [...now.offers, offer] })),
      handOffState: (ref, handOff) => void thread(ref, (now) => ({ ...now, handOff })),
    },
    area: {
      machineLinks: (environmentId) => {
        const state = stateOf(environmentId);
        return {
          get: state.get,
          subscribe: state.subscribe,
          link: (target, access) =>
            simulation.act("links.link", environmentId, () => link(environmentId, target, access)),
          unlink: (id) =>
            simulation.act("links.unlink", environmentId, () => {
              state.set({
                ...state.get(),
                links: state.get().links.filter((one) => one.environmentId !== id),
                choices: state
                  .get()
                  .choices.map((one) =>
                    one.environmentId === id ? { ...one, linked: false } : one,
                  ),
              });
              return ok;
            }),
          refresh: () => {},
          close: () => {},
        };
      },
      handOffTargets: (ref) =>
        simulation.act("handOffTargets", ref.environmentId, () => ({
          ok: true as const,
          targets: [
            { environmentId: SERVER, label: "homelab", blocked: null, projects: null },
            {
              environmentId: EnvironmentId.make("fake-linked-laptop"),
              label: "laptop",
              blocked: null,
              projects: [
                { id: ProjectId.make("a"), title: "scoreboard", path: "/home/me/scoreboard" },
                { id: ProjectId.make("b"), title: "scoreboard old", path: "/home/me/old" },
              ],
            },
            {
              environmentId: EnvironmentId.make("fake-linked-nas"),
              label: "nas",
              blocked: "No project there has the same repository.",
              projects: null,
            },
          ],
        })),
      handOff: move,
      stopHandOff: (ref) =>
        simulation.act("stopHandOff", ref.environmentId, () => {
          thread(ref, (now) => ({ ...now, handOff: null }));
          return ok;
        }),
      takeOver: (ref) =>
        simulation.act("takeOver", ref.environmentId, () => {
          thread(ref, (now) => ({ ...now, handOff: null }));
          return ok;
        }),
      answerOffer: async (ref, id, answer) => {
        const result = await simulation.act("answerOffer", ref.environmentId, () => {
          const offer = thread(ref, (now) => now)?.offers.find((one) => one.id === id);
          if (!offer) return fail("This is already answered.");
          if (answer.type !== "decline" && answer.type !== offer.kind)
            return fail("The agent asked for something else.");
          const linked =
            answer.type === "link" ? link(ref.environmentId, answer.target, answer.access) : ok;
          if (linked.ok)
            thread(ref, (now) => ({ ...now, offers: now.offers.filter((one) => one !== offer) }));
          return linked;
        });
        return result.ok && answer.type === "move" ? move(ref, answer.environmentId) : result;
      },
    },
  };
}
