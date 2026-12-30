import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Host } from "../../types.ts";
import { fakeSetup, fakeSshSteps } from "../known/fake.ts";
import type { SetupFailure } from "../known/types.ts";
import type { Machine, MachinesArea, MachinesState, SshQuestion } from "./types.ts";

const SSH_HOSTS = [
  { name: "homelab", address: "192.168.178.20", from: "config" },
  { name: "nas.lan", address: "nas.lan", from: "known hosts" },
] as const;

const TRACKS = { stable: "0.1.18", nightly: "0.1.19-nightly.20270102.4" } as const;

export interface MachineControls {
  /** The next machine over SSH asks for a password. Any answer but "wrong" is right. */
  readonly sshAsks: () => void;
}

/** The first machine can be updated, the others are up to date. A machine over SSH is only added here, not to the overview. */
export function fakeMachines(
  simulation: Simulation,
  hosts: () => ReadonlyArray<Host>,
): { readonly area: MachinesArea; readonly controls: MachineControls } {
  let state: Source<MachinesState> | null = null;
  let asks = false;
  const questions = createSignal<{ readonly questions: ReadonlyArray<SshQuestion> }>({
    questions: [],
  });
  const answers = new Map<string, (answer: string | null) => void>();
  const start = (): MachinesState => ({
    loading: false,
    lookingForUpdates: false,
    machines: hosts().map(({ environmentId, label, phase, problem }, index): Machine => ({
      environmentId,
      label,
      on: true,
      phase,
      problem,
      diagnosis:
        problem === null
          ? null
          : {
              headline: `${label} does not answer`,
              steps: [`Check that ${label} is awake.`, `Start T3 Code on ${label}.`],
              report: `T3 Code connection to ${label}: ${label} does not answer`,
            },
      mcpUrl: index === 0 ? "http://127.0.0.1:3773/mcp" : null,
      pullRequests: hosts().length < 2 ? null : { allowed: "off", why: null },
      icon: { chosen: null, own: index === 0 ? "server" : "laptop" },
      system: index === 0 ? "Linux x64" : "macOS arm64",
      version: index === 0 ? "0.1.17" : "0.1.18",
      track: "stable",
      routes: [
        {
          id: "lan",
          name: index === 0 ? "This device" : "LAN",
          address: index === 0 ? "http://127.0.0.1:3773" : "http://192.168.178.31:3773",
          active: phase === "connected",
          refused: false,
          found: false,
          editable: true,
        },
        {
          id: "tailnet",
          name: "Tailscale",
          address: "http://100.80.12.4:3773",
          active: false,
          refused: false,
          found: true,
          editable: false,
        },
      ],
      update: { latest: null, blocked: null, running: null, problem: null },
      connect:
        phase === "connected"
          ? {
              linked: index === 0,
              reachable: index === 0 ? true : null,
              problem: null,
              command: index === 0 ? "t3 connect unlink" : "t3 connect link",
              publishing:
                index === 0 ? { on: true, command: "t3 connect publish --disable" } : null,
            }
          : null,
    })),
  });
  const list = () => (state ??= createSignal(start()));
  const change = (id: EnvironmentId, patch: (machine: Machine) => Partial<Machine>) => {
    const now = list().get();
    list().set({
      ...now,
      machines: now.machines.map((one) =>
        one.environmentId === id ? { ...one, ...patch(one) } : one,
      ),
    });
    return { ok: true as const };
  };
  const find = (id: EnvironmentId) =>
    list()
      .get()
      .machines.find((one) => one.environmentId === id);

  const ask = (destination: string, attempt: number) =>
    new Promise<string | null>((resolve) => {
      const id = `ssh-${attempt}`;
      answers.set(id, (answer) => {
        answers.delete(id);
        questions.set({ questions: [] });
        resolve(answer);
      });
      questions.set({
        questions: [{ id, destination, attempt, prompt: `Password for ${destination}` }],
      });
    });

  return {
    controls: { sshAsks: () => void (asks = true) },
    area: {
      setPullRequestSharing: (id, allowed) =>
        simulation.act("setPullRequestSharing", null, () =>
          change(id, () => ({ pullRequests: { allowed, why: null } })),
        ),
      machines: () => ({
        get: () => list().get(),
        subscribe: (listener) => list().subscribe(listener),
        turn: (id, on) =>
          simulation.act("machines.turn", null, () =>
            change(id, ({ routes }) => ({
              on,
              phase: on ? "connected" : "off",
              routes: routes.map((route, index) => ({ ...route, active: on && index === 0 })),
            })),
          ),
        addRoute: (id, link) =>
          simulation.act("machines.addRoute", null, () => {
            if (!URL.canParse(link)) return fail("Paste the whole link that `t3 pair` printed.");
            const { origin, hostname } = new URL(link);
            return change(id, ({ routes }) => ({
              routes: [
                ...routes,
                {
                  id: origin,
                  name: hostname,
                  address: origin,
                  active: false,
                  refused: false,
                  found: false,
                  editable: false,
                },
              ],
            }));
          }),
        removeRoute: (id, routeId) =>
          simulation.act("machines.removeRoute", null, () =>
            (find(id)?.routes.length ?? 0) < 2
              ? fail("This is the only way to the machine. Remove the machine instead.")
              : change(id, ({ routes }) => ({
                  routes: routes.filter((route) => route.id !== routeId),
                })),
          ),
        moveRoute: (id, routeId, to) =>
          simulation.act("machines.moveRoute", null, () =>
            change(id, ({ routes }) => {
              const moved = routes.find((route) => route.id === routeId);
              const rest = routes.filter((route) => route !== moved);
              return { routes: moved ? rest.toSpliced(to, 0, moved) : routes };
            }),
          ),
        changeAddress: (id, address, untried = false) =>
          simulation.act("machines.changeAddress", null, () =>
            !untried && new URL(address).hostname.endsWith(".invalid")
              ? { ok: false, message: `Nothing answers at ${address}.` }
              : change(id, ({ routes }) => ({
                  routes: routes.map((route) => (route.editable ? { ...route, address } : route)),
                })),
          ),
        lookForUpdates: async () => {
          list().set({ ...list().get(), lookingForUpdates: true });
          const result = await simulation.act("machines.lookForUpdates", null, () => ({
            ok: true as const,
          }));
          const now = list().get();
          list().set({
            ...now,
            lookingForUpdates: false,
            machines: now.machines.map((one) => ({
              ...one,
              update: {
                ...one.update,
                latest: result.ok && one.version === "0.1.17" ? "0.1.18" : one.update.latest,
              },
            })),
          });
          return result;
        },
        update: async (id) => {
          const latest = find(id)?.update.latest;
          if (!latest) return fail("There is no newer T3 Code for this machine.");
          for (const running of ["Downloading…", "Restarting…"]) {
            change(id, ({ update }) => ({ update: { ...update, running, problem: null } }));
            const result = await simulation.act("machines.update", id, () => null);
            if (result === null) continue;
            change(id, ({ update }) => ({
              update: { ...update, running: null, problem: result.message },
            }));
            return result;
          }
          return change(id, () => ({
            version: latest,
            update: { latest: null, blocked: null, running: null, problem: null },
          }));
        },
        lookAtTrack: (id, to) =>
          simulation.act("machines.lookAtTrack", id, () => ({
            ok: true as const,
            move: {
              version: TRACKS[to],
              why:
                to === "stable" && find(id)?.track === "nightly"
                  ? `Its database has changes that ${TRACKS.stable} does not know yet. Stay on Nightly until Stable has them.`
                  : null,
              command: null,
            },
          })),
        changeTrack: (id, to) =>
          simulation.act("machines.changeTrack", id, () =>
            change(id, () => ({ version: TRACKS[to], track: to })),
          ),
        close: () => {},
      }),
      sshHosts: () =>
        simulation.act("sshHosts", null, () => ({ ok: true as const, hosts: SSH_HOSTS })),
      addSsh: (host) => {
        const setup = fakeSetup(simulation, async (steps) => {
          const failed = (kind: SetupFailure["kind"], text: string) =>
            steps.fail({ kind, text, addresses: [], older: null, left: ["by link"] });
          for (let attempt = 1; asks; attempt += 1) {
            const answer = await ask(host, attempt);
            if (answer === null) return failed("ssh", `Signing in to ${host} was cancelled.`);
            asks = answer === "wrong";
          }
          if (!(await fakeSshSteps(host, steps))) return;
          const result = await simulation.act("addSsh", null, () => null);
          if (result !== null) return failed("ssh", result.message);
          if (!steps.running()) return;
          const id = EnvironmentId.make(`fake-ssh-${host}`);
          const now = list().get();
          list().set({
            ...now,
            machines: [
              ...now.machines,
              {
                ...now.machines[0]!,
                environmentId: id,
                label: host,
                phase: "connected",
                version: "0.1.18",
                connect: null,
                routes: [
                  {
                    id: "ssh",
                    name: `SSH ${host}`,
                    address: host,
                    active: true,
                    refused: false,
                    found: false,
                    editable: false,
                  },
                ],
              },
            ],
          });
          steps.done(id);
        });
        return {
          ...setup,
          cancel: () => {
            setup.cancel();
            questions.set({ questions: [] });
          },
        };
      },
      sshQuestions: questions,
      answerSsh: (id, answer) => answers.get(id)?.(answer),
    },
  };
}
