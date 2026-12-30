import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { AccessArea, AccessState } from "./types.ts";
import { NAME } from "../../../name.ts";

const DAY = 86_400_000;
const READ = ["orchestration:read", "filesystem:read", "terminal:read"];
const FULL = [
  ...READ,
  "orchestration:operate",
  "terminal:operate",
  "settings:write",
  "access:write",
];
const ok = { ok: true } as const;

/** This client, a browser that is connected, a phone from last week, an open link and a device that waits. */
export function fakeAccess(
  simulation: Simulation,
  now: number,
  rename: (environmentId: EnvironmentId, name: string) => void,
): AccessArea {
  const machines = new Map<EnvironmentId, Source<AccessState>>();
  let made = 0;
  const machine = (environmentId: EnvironmentId) => {
    const state =
      machines.get(environmentId) ??
      createSignal<AccessState>({
        loading: false,
        unavailable: null,
        noLinks: null,
        sessions: [
          {
            id: "session-here",
            name: NAME,
            kind: "desktop",
            details: "Linux",
            connected: true,
            lastSeen: now,
            current: true,
            scopes: FULL,
            connect: false,
          },
          {
            id: "session-browser",
            name: "Firefox",
            kind: "desktop",
            details: "Linux · Firefox",
            connected: true,
            lastSeen: now - 60_000,
            current: false,
            scopes: FULL,
            connect: false,
          },
          {
            id: "session-phone",
            name: "Phone",
            kind: "mobile",
            details: "Android",
            connected: false,
            lastSeen: now - 7 * DAY,
            current: false,
            scopes: FULL,
            connect: true,
          },
        ],
        links: [
          { id: "link-old", label: "Tablet in the hall", expiresAt: now + 600_000, scopes: READ },
        ],
        requests: [{ id: "request-1", name: "Work laptop", code: "48-13-77" }],
      });
    machines.set(environmentId, state);
    return state;
  };
  return {
    access: (environmentId) => {
      const state = machine(environmentId);
      const patch = (change: Partial<AccessState>) => state.set({ ...state.get(), ...change });
      return {
        get: state.get,
        subscribe: state.subscribe,
        createLink: ({ label, access }) =>
          simulation.act("access.createLink", environmentId, () => {
            const id = `link-${(made += 1)}`;
            const expiresAt = now + 900_000;
            const scopes = access === "read" ? READ : FULL;
            patch({
              links: [
                { id, label: label?.trim() || null, expiresAt, scopes },
                ...state.get().links,
              ],
            });
            return {
              ok: true as const,
              link: {
                id,
                expiresAt,
                addresses: [
                  { name: "Tailscale", url: `http://100.80.12.4:3773/pair#token=FAKE-${made}` },
                  { name: "LAN", url: `http://192.168.178.31:3773/pair#token=FAKE-${made}` },
                ],
              },
            };
          }),
        revokeLink: (id) =>
          simulation.act("access.revokeLink", environmentId, () => {
            patch({ links: state.get().links.filter((link) => link.id !== id) });
            return ok;
          }),
        revokeSession: (id) =>
          simulation.act("access.revokeSession", environmentId, () => {
            const session = state.get().sessions.find((one) => one.id === id);
            if (!session) return fail("This client is gone already.");
            if (session.current) return fail("This is the client you are using.");
            patch({ sessions: state.get().sessions.filter((one) => one !== session) });
            return ok;
          }),
        revokeOthers: () =>
          simulation.act("access.revokeOthers", environmentId, () => {
            const { sessions } = state.get();
            const kept = sessions.filter(({ current }) => current);
            patch({ sessions: kept });
            return { ok: true as const, count: sessions.length - kept.length };
          }),
        answerRequest: (id) =>
          simulation.act("access.answerRequest", environmentId, () => {
            patch({ requests: state.get().requests.filter((request) => request.id !== id) });
            return ok;
          }),
        close: () => {},
      };
    },
    setMachineIcon: (environmentId) => simulation.act("setMachineIcon", environmentId, () => ok),
    renameMachine: (environmentId, name) =>
      simulation.act("renameMachine", environmentId, () => {
        rename(environmentId, name.trim());
        return ok;
      }),
  };
}
