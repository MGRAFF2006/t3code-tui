/** The agents of a machine: which are there, what state they are in, and what can be done about it. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { Result, Signal } from "../../types.ts";

export interface ProviderUpdate {
  /** "Update available", "Unsupported version", "Reinstall needed", "Could not check for updates". */
  readonly title: string;
  readonly detail: string | null;
  /** Does the same by hand on that machine, where the command is known. */
  readonly command: string | null;
  readonly urgent: boolean;
  /** The words of what `update` does. Null when T3 Code cannot do it itself. */
  readonly action: string | null;
}

export interface ProviderInfo {
  readonly id: ProviderInstanceId;
  /** `codex`, `claudeAgent`: the kind of agent. Several instances can share one. */
  readonly driver: string;
  readonly name: string;
  /** The program behind the name: "Claude Code" for an instance called "Work". */
  readonly program: string;
  readonly enabled: boolean;
  /** `attention` is a step to take, `broken` a failure, `quiet` still unknown. */
  readonly state: "ready" | "attention" | "broken" | "off" | "quiet";
  /** "Signed in · Claude Max", "Not installed". */
  readonly headline: string;
  readonly detail: string | null;
  readonly email: string | null;
  readonly version: string | null;
  readonly checkedAt: string;
  readonly models: ReadonlyArray<string>;
  readonly update: ProviderUpdate | null;
  /** What a running update is doing. */
  readonly updating: string | null;
  /** Why the last update did not finish. */
  readonly updateProblem: string | null;
  /** After an update that a running server of the agent has not picked up yet. */
  readonly restart: string | null;
  readonly account: {
    readonly signedIn: boolean;
    /** What to do about the account, in a sentence. */
    readonly line: string;
    /** Whether T3 can tell. Not for every agent it can. */
    readonly known: boolean;
    readonly canSignIn: boolean;
    readonly canSignOut: boolean;
    /** What else signing out reaches, to say before it. */
    readonly signOutQuestion: string;
    readonly help: string | null;
  };
  readonly canInstall: boolean;
  /** `agentSessions` can list what it kept outside of T3. */
  readonly keepsSessions: boolean;
}

export interface ProvidersState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** In the order of the desktop app's page, those that are off too. */
  readonly providers: ReadonlyArray<ProviderInfo>;
  /** Why nothing can be changed here, for this client. */
  readonly locked: string | null;
}

export interface Providers extends Signal<ProvidersState> {
  /** Looks at every agent again, or at one. Takes seconds. */
  readonly refresh: (id?: ProviderInstanceId) => Promise<Result>;
  readonly setEnabled: (id: ProviderInstanceId, enabled: boolean) => Promise<Result>;
  /** Comes back when the update is done; meanwhile `updating` says how far it is. */
  readonly update: (id: ProviderInstanceId) => Promise<Result>;
  readonly close: () => void;
}

export type SignInStep =
  /** Open `url`. When `paste` is set the page may end somewhere unreachable: `paste` then takes what it shows. */
  | { readonly kind: "browser"; readonly url: string; readonly paste: "address" | "code" | null }
  /** Open `url` and enter `code` there. */
  | { readonly kind: "code"; readonly url: string; readonly code: string }
  /** The agent's own sign-in, in a terminal: raw output, answered with `type`. */
  | { readonly kind: "terminal"; readonly output: string }
  | {
      readonly kind: "form";
      readonly fields: ReadonlyArray<{
        readonly name: string;
        readonly label: string;
        readonly secret: boolean;
      }>;
    }
  /** The machine has no keychain. Answered with `allow`. */
  | { readonly kind: "storage"; readonly question: string };

export interface SignInState {
  readonly loading: boolean;
  readonly phase: "idle" | "starting" | "waiting" | "checking" | "done" | "failed" | "cancelled";
  /** What goes on, or why it failed. */
  readonly message: string | null;
  /** The ways to sign in. None for an agent that T3 Code cannot sign in: that takes its own tools. */
  readonly methods: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly explanation: string | null;
    readonly email: string | null;
  }>;
  readonly step: SignInStep | null;
  readonly install: {
    readonly phase: "none" | "running" | "done" | "failed";
    /** "Downloading 12 MB of 80 MB." */
    readonly message: string | null;
    readonly percent: number | null;
    /** To say before it starts: whose installer runs. */
    readonly note: string | null;
  };
}

/** Values typed here go to that machine only. They are never kept, stored or logged on this one. */
export interface SignIn extends Signal<SignInState> {
  /**
   * `browserHere`: the browser runs on the agent's machine, so the page can finish the sign-in by itself.
   * Without it the page gives a code, which works from everywhere, over SSH too.
   */
  readonly start: (methodId?: string, browserHere?: boolean) => Promise<Result>;
  /** To call when the page is opened or its address copied. */
  readonly opened: () => Promise<Result>;
  readonly paste: (text: string) => Promise<Result>;
  readonly enter: (values: Readonly<Record<string, string>>) => Promise<Result>;
  readonly type: (data: string) => Promise<Result>;
  readonly resize: (cols: number, rows: number) => Promise<Result>;
  readonly allow: (yes: boolean) => Promise<Result>;
  readonly cancel: () => Promise<Result>;
  /** Stops threads that run with this account. */
  readonly signOut: () => Promise<Result>;
  /** Installs the agent's program on that machine. */
  readonly install: () => Promise<Result>;
  readonly cancelInstall: () => Promise<Result>;
  readonly close: () => void;
}

export interface ProvidersArea {
  readonly providers: (environmentId: EnvironmentId) => Providers;
  readonly signInAgent: (environmentId: EnvironmentId, id: ProviderInstanceId) => SignIn;
}
