/** Settings, agents and usage of machines, as the interface uses them. */
import type { ArchivedThread, TagFilter } from "./areas/manage/types.ts";
import type { Access, AccessState } from "./areas/access/types.ts";
import type { Forwards, ForwardsState } from "./areas/forwards/types.ts";
import type { Devices, DevicesState } from "./areas/devices/types.ts";
import type { Diagnostics, DiagnosticsState } from "./areas/diagnostics/types.ts";
import type { LinkedThread } from "./areas/linked/types.ts";
import type { Placement, PlacementArea } from "./areas/placement/types.ts";
import type { Previews, PreviewsState } from "./areas/previews/types.ts";
import type { Storage, StorageState } from "./areas/storage/types.ts";
import type { ScheduledTasks, ScheduledTasksState } from "./areas/schedule/types.ts";
import type { OpenWorkflowRun, Workflows, WorkflowsState } from "./areas/workflows/types.ts";
import type { LinksState, MachineLinks } from "./areas/links/types.ts";
import type {
  MachineList,
  MachinesArea,
  MachinesState,
  SshQuestion,
} from "./areas/machines/types.ts";
import type { Providers, ProvidersState } from "./areas/providers/types.ts";
import { SETUP_START } from "./areas/known/setup.ts";
import type {
  KnownArea,
  KnownMachines,
  KnownMachinesState,
  Setup,
  SetupState,
} from "./areas/known/types.ts";
import type { Settings, SettingsState } from "./areas/settings/types.ts";
import type { Scripts, ScriptsState } from "./areas/scripts/types.ts";
import type { Tools, ToolsState } from "./areas/tools/types.ts";
import type { Secrets, SecretsState } from "./areas/secrets/types.ts";
import type {
  Generators,
  GeneratorsState,
  LimitSources,
  LimitSourcesState,
} from "./areas/services/types.ts";
import type { AgentSessions, AgentSessionsState } from "./areas/acp/types.ts";
import type { Prices, PricesState } from "./areas/prices/types.ts";
import type { AgentSettings, AgentSettingsState } from "./areas/agent-settings/types.ts";
import type { Usage, UsageState } from "./areas/usage/types.ts";
import type { YearState } from "./areas/year/types.ts";
import type { OpenThread, Signal, T3Client } from "./types.ts";
import type { Bridge } from "./worker/bridge.ts";
import { emptyThread } from "./empty-thread.ts";
import { SIGN_IN_START, signInBox } from "./sign-in-box.ts";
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

const NO_SERVICES = { loading: true, locked: null, items: [] } as const;

export const machineBoxes = (
  bridge: Bridge,
): Pick<
  T3Client,
  | "settings"
  | "scripts"
  | "tools"
  | "secrets"
  | "agentSettings"
  | "generators"
  | "agentSessions"
  | "prices"
  | "limitSources"
  | "providers"
  | "signInAgent"
  | "usage"
  | "year"
  | "machineLinks"
  | "scheduledTasks"
  | "access"
  | "forwards"
  | "diagnostics"
  | "storage"
  | "previews"
  | "devices"
  | "workflows"
  | "workflowRun"
  | "archivedThreads"
  | "tagFilter"
  | keyof MachinesArea
  | keyof KnownArea
  | keyof PlacementArea
  | "openLinked"
> => {
  const placement = bridge.watch<"placement", Placement>("placement", [], {
    on: false,
    machines: [],
  });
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
    access: (environmentId) =>
      forward<AccessState, Access>(
        bridge.watch<"access", AccessState>("access", [environmentId], {
          loading: true,
          unavailable: null,
          noLinks: null,
          sessions: [],
          links: [],
          requests: [],
        }),
        ["createLink", "revokeLink", "revokeSession", "revokeOthers", "answerRequest"],
      ),
    forwards: (environmentId) =>
      forward<ForwardsState, Forwards>(
        bridge.watch<"forwards", ForwardsState>("forwards", [environmentId], {
          unavailable: null,
          forwards: [],
          listening: [],
        }),
        ["start", "stop"],
      ),
    diagnostics: (environmentId) =>
      forward<DiagnosticsState, Diagnostics>(
        bridge.watch<"diagnostics", DiagnosticsState>("diagnostics", [environmentId], {
          loading: true,
          problem: null,
          readAt: null,
          load: null,
          failures: [],
          warnings: [],
          unmeasured: { load: null, processes: null },
          slowest: [],
          processes: [],
          report: "",
        }),
        ["refresh", "signal"],
      ),
    storage: (environmentId) =>
      forward<StorageState, Storage>(
        bridge.watch<"storage", StorageState>("storage", [environmentId], {
          loading: true,
          problem: null,
          disks: [],
          database: null,
          cannotCleanUp: null,
          lastCleanup: null,
        }),
        ["cleanUp", "reclaim"],
      ),
    previews: (ref) =>
      forward<PreviewsState, Previews>(
        bridge.watch<"previews", PreviewsState>("previews", [ref], {
          loading: true,
          problem: null,
          tabs: [],
          servers: [],
          sizes: [],
        }),
        [
          "open",
          "closeTab",
          "stopServer",
          "go",
          "zoom",
          "appearance",
          "resize",
          "clear",
          "clearProfile",
          "picture",
          "hold",
        ],
      ),
    devices: (environmentId) =>
      forward<DevicesState, Devices>(
        bridge.watch<"devices", DevicesState>("devices", [environmentId], {
          loading: true,
          unavailable: null,
          setUp: null,
          devices: [],
          sources: [],
        }),
        [
          "open",
          "release",
          "powerOff",
          "refresh",
          "setUp",
          "settings",
          "change",
          "picture",
          "testSource",
          "saveSource",
          "removeSource",
        ],
      ),
    scheduledTasks: (environmentId) =>
      forward<ScheduledTasksState, ScheduledTasks>(
        bridge.watch<"scheduledTasks", ScheduledTasksState>("scheduledTasks", [environmentId], {
          loading: true,
          problem: null,
          tasks: [],
          timeZone: null,
        }),
        ["create", "change", "pause", "runNow", "remove", "newToken", "deliveries", "delivery"],
      ),
    workflows: (environmentId) =>
      forward<WorkflowsState, Workflows>(
        bridge.watch<"workflows", WorkflowsState>("workflows", [environmentId], {
          loading: true,
          problem: null,
          unavailable: null,
          workflows: [],
          runs: [],
          unlisted: 0,
          definitionProblem: null,
        }),
        ["answer", "resume", "cancel"],
      ),
    workflowRun: (environmentId, runId): OpenWorkflowRun =>
      bridge.watch<"workflowRun", ReturnType<OpenWorkflowRun["get"]>>(
        "workflowRun",
        [environmentId, runId],
        { loading: true, problem: null, details: null },
      ),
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
          "lookAtTrack",
          "changeTrack",
        ],
      ),
    setPullRequestSharing: (environmentId, allowed) =>
      bridge.call("setPullRequestSharing", [environmentId, allowed]),
    openLinked: (through, target) =>
      forward<OpenThread, LinkedThread>(
        bridge.watch<"linkedThread", OpenThread>(
          "linkedThread",
          [through, target],
          emptyThread(target, undefined),
        ),
        ["loadEarlier", "detail"],
        ["toggle"],
      ),
    placement: {
      get: placement.get,
      subscribe: placement.subscribe,
    },
    setPlacement: (change) => bridge.call("setPlacement", [change]),
    placeThread: (from, model) => bridge.call("placeThread", [from, model]),
    sshHosts: () => bridge.call("sshHosts", []),
    addSsh: (host) =>
      forward<SetupState, Setup>(
        bridge.watch<"addSsh", SetupState>("addSsh", [host], SETUP_START),
        [],
        ["answer", "cancel"],
      ),
    knownMachines: () =>
      forward<KnownMachinesState, KnownMachines>(
        bridge.watch<"knownMachines", KnownMachinesState>("knownMachines", [], {
          loading: true,
          machines: [],
          inClear: [],
        }),
        ["toTunnel"],
        ["refresh"],
      ),
    connectKnown: (id, way) =>
      forward<SetupState, Setup>(
        bridge.watch<"connectKnown", SetupState>("connectKnown", [id, way], SETUP_START),
        [],
        ["answer", "cancel"],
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
        ["set", "reset", "test"],
      ),
    scripts: (environmentId, projectId) =>
      forward<ScriptsState, Scripts>(
        bridge.watch<"scripts", ScriptsState>("scripts", [environmentId, projectId], {
          loading: true,
          problem: null,
          scripts: [],
          own: false,
          locked: null,
        }),
        ["save", "remove", "move", "useMachines"],
      ),
    tools: (environmentId, projectId) =>
      forward<ToolsState, Tools>(
        bridge.watch<"tools", ToolsState>("tools", [environmentId, projectId], {
          loading: true,
          problem: null,
          servers: [],
          skills: [],
          approvals: [],
          serversLocked: null,
          locked: null,
        }),
        [
          "turnServer",
          "turnSkill",
          "followMachine",
          "form",
          "save",
          "remove",
          "signIn",
          "finishSignIn",
          "signOut",
          "forgetApproval",
        ],
        ["refresh"],
      ),
    secrets: (environmentId) =>
      forward<SecretsState, Secrets>(
        bridge.watch<"secrets", SecretsState>("secrets", [environmentId], {
          loading: true,
          unavailable: null,
          locked: null,
          sources: [],
          answersRequests: false,
          storesTyped: false,
          storesReferences: false,
        }),
        ["save", "remove", "check"],
      ),
    agentSessions: (environmentId, id, projectId) =>
      forward<AgentSessionsState, AgentSessions>(
        bridge.watch<"agentSessions", AgentSessionsState>(
          "agentSessions",
          [environmentId, id, projectId],
          {
            loading: true,
            problem: null,
            sessions: [],
            more: false,
            cannotTake: null,
            canRemove: false,
            busy: null,
          },
        ),
        ["loadMore", "take", "remove", "refresh"],
      ),
    prices: (environmentId) =>
      forward<PricesState, Prices>(
        bridge.watch<"prices", PricesState>("prices", [environmentId], {
          loading: true,
          locked: null,
          own: [],
          canCountAs: false,
        }),
        ["set", "countAs", "clear"],
      ),
    generators: (environmentId) =>
      forward<GeneratorsState, Generators>(
        bridge.watch<"generators", GeneratorsState>("generators", [environmentId], NO_SERVICES),
        ["save", "setOn", "remove", "test"],
      ),
    limitSources: (environmentId) =>
      forward<LimitSourcesState, LimitSources>(
        bridge.watch<"limitSources", LimitSourcesState>(
          "limitSources",
          [environmentId],
          NO_SERVICES,
        ),
        ["save", "setOn", "remove"],
      ),
    agentSettings: (environmentId, id) =>
      forward<AgentSettingsState, AgentSettings>(
        bridge.watch<"agentSettings", AgentSettingsState>("agentSettings", [environmentId, id], {
          loading: true,
          problem: null,
          name: "",
          program: "",
          fields: [],
          arguments: null,
          variables: [],
          models: [],
          canAddModels: false,
          removal: null,
          inProjects: [],
          locked: null,
        }),
        [
          "set",
          "setSecret",
          "setArguments",
          "setVariable",
          "removeVariable",
          "setFavorite",
          "setHidden",
          "moveModel",
          "addModel",
          "removeModel",
          "setInProject",
          "remove",
        ],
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
      signInBox(bridge.watch("signInAgent", [environmentId, id], SIGN_IN_START)),
    usage: (days, environmentIds) =>
      forward<UsageState, Usage>(
        bridge.watch<"usage", UsageState>("usage", [days, environmentIds], {
          ...NOTHING_COUNTED,
          days,
        }),
        ["refresh", "useReset", "answer"],
        ["period"],
      ),
    year: () =>
      bridge.watch<"year", YearState>("year", [], {
        loading: true,
        report: null,
        missing: [],
        unasked: 0,
      }),
  };
};
