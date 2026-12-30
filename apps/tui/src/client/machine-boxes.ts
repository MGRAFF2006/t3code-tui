/** Settings, agents and usage of machines, as the interface uses them. */
import type { ArchivedThread, TagFilter } from "./areas/manage/types.ts";
import type { LinksState, MachineLinks } from "./areas/links/types.ts";
import type {
  MachineList,
  MachinesArea,
  MachinesState,
  SshQuestion,
  SshSetup,
  SshSetupState,
} from "./areas/machines/types.ts";
import type { Providers, ProvidersState, SignIn, SignInState } from "./areas/providers/types.ts";
import type { Settings, SettingsState } from "./areas/settings/types.ts";
import type { Usage, UsageState } from "./areas/usage/types.ts";
import type { Signal, T3Client } from "./types.ts";
import type { Bridge } from "./worker/bridge.ts";
import { forward } from "./worker/forward.ts";

const NOTHING_COUNTED: Omit<UsageState, "days"> = {
  loading: true,
  refreshing: false,
  limits: [],
  limitNotes: [],
  total: {
    tokens: 0,
    cost: 0,
    input: 0,
    cached: 0,
    cacheWritten: 0,
    output: 0,
    thinking: 0,
    sessions: 0,
    partlyUnpriced: false,
  },
  agents: [],
  models: [],
  timeline: [],
  problems: [],
  questions: [],
};

export const machineBoxes = (
  bridge: Bridge,
): Pick<
  T3Client,
  | "settings"
  | "providers"
  | "signInAgent"
  | "usage"
  | "machineLinks"
  | "archivedThreads"
  | "tagFilter"
  | keyof MachinesArea
> => {
  const filters = new Map<string, Signal<TagFilter>>();
  return {
    archivedThreads: () =>
      bridge.watch("archivedThreads", [], {
        loading: true,
        problem: null,
        threads: [] as ReadonlyArray<ArchivedThread>,
      }),
    tagFilter: (environmentId) => {
      let filter = filters.get(environmentId);
      if (!filter) {
        filter = bridge.watch<"tagFilter", TagFilter>("tagFilter", [environmentId], {
          on: false,
          hidden: [],
          known: [],
        });
        filters.set(environmentId, filter);
      }
      return filter;
    },
    machineLinks: (environmentId) =>
      forward<LinksState, MachineLinks>(
        bridge.watch<"machineLinks", LinksState>("machineLinks", [environmentId], {
          loading: true,
          problem: null,
          unavailable: null,
          links: [],
          choices: [],
        }),
        ["link", "unlink"],
        ["refresh"],
      ),
    machines: () =>
      forward<MachinesState, MachineList>(
        bridge.watch<"machines", MachinesState>("machines", [], {
          loading: true,
          machines: [],
          lookingForUpdates: false,
        }),
        [
          "turn",
          "addRoute",
          "removeRoute",
          "moveRoute",
          "changeAddress",
          "lookForUpdates",
          "update",
        ],
      ),
    sshHosts: () => bridge.call("sshHosts", []),
    addSsh: (host) =>
      forward<SshSetupState, SshSetup>(
        bridge.watch<"addSsh", SshSetupState>("addSsh", [host], {
          state: "running",
          problem: null,
          environmentId: null,
        }),
        [],
        ["cancel"],
      ),
    sshQuestions: bridge.watch("sshQuestions", [], {
      questions: [] as ReadonlyArray<SshQuestion>,
    }),
    answerSsh: (id, answer) => void bridge.call("answerSsh", [id, answer]),
    settings: (environmentId, projectId) =>
      forward<SettingsState, Settings>(
        bridge.watch<"settings", SettingsState>("settings", [environmentId, projectId], {
          loading: true,
          problem: null,
          settings: [],
        }),
        ["set", "reset"],
      ),
    providers: (environmentId) =>
      forward<ProvidersState, Providers>(
        bridge.watch<"providers", ProvidersState>("providers", [environmentId], {
          loading: true,
          problem: null,
          providers: [],
          locked: null,
        }),
        ["refresh", "setEnabled", "update"],
      ),
    signInAgent: (environmentId, id) =>
      forward<SignInState, SignIn>(
        bridge.watch<"signInAgent", SignInState>("signInAgent", [environmentId, id], {
          loading: true,
          phase: "idle",
          message: null,
          methods: [],
          step: null,
          install: { phase: "none", message: null, percent: null, note: null },
        }),
        [
          "start",
          "opened",
          "paste",
          "enter",
          "type",
          "resize",
          "allow",
          "cancel",
          "signOut",
          "install",
          "cancelInstall",
        ],
      ),
    usage: (days, environmentIds) =>
      forward<UsageState, Usage>(
        bridge.watch<"usage", UsageState>("usage", [days, environmentIds], {
          ...NOTHING_COUNTED,
          days,
        }),
        ["refresh", "useReset", "answer"],
        ["period"],
      ),
  };
};
