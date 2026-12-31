/** The machines this client knows: the ways to reach each one, setting one up over SSH, and updating T3 Code there. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Host, Result, Signal } from "../../types.ts";
import type { Setup } from "../known/types.ts";

export interface MachineRoute {
  readonly id: string;
  /** "This device", "LAN", "Tailscale", "SSH user@host", or the name of a public address. */
  readonly name: string;
  readonly address: string | null;
  /** In use right now. */
  readonly active: boolean;
  /** The machine did not accept this client's access on this way, while another one works. */
  readonly refused: boolean;
  /** Found over another way, whose access it borrows. It comes back by itself after a removal. */
  readonly found: boolean;
  /** The address can be changed in place. */
  readonly editable: boolean;
}

export interface MachineUpdate {
  /** The newest release for the machine's channel. null until `lookForUpdates` and when there is none. */
  readonly latest: string | null;
  /** Why it cannot be updated from here although there is one. */
  readonly blocked: string | null;
  /** "Downloading…", "Restarting…". */
  readonly running: string | null;
  readonly problem: string | null;
}

export type ReleaseTrack = "stable" | "nightly";

/** What moving to the other track would bring. */
export interface TrackMove {
  readonly version: string;
  /** Why it cannot be done from here. */
  readonly why: string | null;
  /** What does it, typed on that machine. */
  readonly command: string | null;
}

/** `act` may do more than the machine a pull request belongs to could do itself. */
export type PullRequestSharing = "off" | "read" | "act";

/** T3's own names for what a machine is. */
export type MachineIcon =
  | "server"
  | "cloud"
  | "linux"
  | "desktop"
  | "laptop"
  | "mac-mini"
  | "mac-studio";

export interface Machine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  /** Off machines are kept, but this client neither connects to them nor lists their threads. */
  readonly on: boolean;
  readonly phase: Host["phase"] | "off";
  readonly problem: string | null;
  /** It was set up anew and stands in the list a second time. This is the one from before. */
  readonly outlived?: boolean;
  /** What T3 found out about a connection that does not work, when that is more than `problem`. */
  readonly diagnosis: {
    /** "nas does not answer". */
    readonly headline: string;
    /** What helps, one sentence each. */
    readonly steps: ReadonlyArray<string>;
    /** Everything as text, for a report. */
    readonly report: string;
  } | null;
  /** What the apps with pictures show for it: what somebody chose, else what the machine takes itself for. */
  readonly icon: { readonly chosen: MachineIcon | null; readonly own: MachineIcon } | null;
  /** "Linux x64". null while nothing is known. */
  readonly system: string | null;
  readonly version: string | null;
  /** null for a preview and while the version is not known. */
  readonly track: ReleaseTrack | null;
  /** In the order they are tried. */
  readonly routes: ReadonlyArray<MachineRoute>;
  readonly update: MachineUpdate;
  /** Where other agents can work with this machine's T3. They sign in there. null when no address is known. */
  readonly mcpUrl: string | null;
  /**
   * What the machines may do for each other with pull requests, through each one's own sign-in at GitHub or GitLab. It
   * works between machines that both allow it, and only from this client. null while there is only one machine.
   */
  readonly pullRequests: {
    readonly allowed: PullRequestSharing;
    /** Why it cannot be changed. */
    readonly why: string | null;
  } | null;
  /**
   * T3 Connect on that machine, so that the apps reach it from everywhere. This client cannot use it itself: T3's relay
   * only takes the sign-in of its apps. null when the machine does not say.
   */
  readonly connect: {
    readonly linked: boolean;
    /** Whether the way over T3 Connect works, as the machine checked it. null when it has not checked. */
    readonly reachable: boolean | null;
    readonly problem: string | null;
    /** To type on that machine: links it, or ends the link. */
    readonly command: string;
    /**
     * The machine tells the phones of its T3 Connect account what agents do: pushes and Live Activities. null while it is
     * not linked. Only an app that is signed in there, or this command on that machine, changes it.
     */
    readonly publishing: { readonly on: boolean; readonly command: string } | null;
  } | null;
}

export interface MachinesState {
  readonly loading: boolean;
  readonly machines: ReadonlyArray<Machine>;
  readonly lookingForUpdates: boolean;
}

export interface MachineList extends Signal<MachinesState> {
  readonly turn: (environmentId: EnvironmentId, on: boolean) => Promise<Result>;
  /** Another way to the same machine, with a link from `t3 pair`. A link of another machine is refused unspent. */
  readonly addRoute: (environmentId: EnvironmentId, link: string) => Promise<Result>;
  readonly removeRoute: (environmentId: EnvironmentId, routeId: string) => Promise<Result>;
  /** `to` is the new place in `routes`, from 0. */
  readonly moveRoute: (
    environmentId: EnvironmentId,
    routeId: string,
    to: number,
  ) => Promise<Result>;
  /** Asks at the address first. `untried` keeps one where nothing answers right now, such as of a machine that is off. */
  readonly changeAddress: (
    environmentId: EnvironmentId,
    address: string,
    untried?: boolean,
  ) => Promise<Result>;
  /** Asks GitHub for the newest release, once for every channel in use. */
  readonly lookForUpdates: () => Promise<Result>;
  /** Restarts T3 Code there, which may interrupt running threads: ask before. Comes back when it is done. */
  readonly update: (environmentId: EnvironmentId) => Promise<Result>;
  /** Asks the machine what the newest release of the other track is, and whether its database may go there. */
  readonly lookAtTrack: (
    environmentId: EnvironmentId,
    to: ReleaseTrack,
  ) => Promise<{ readonly ok: true; readonly move: TrackMove } | Failure>;
  /** Installs that release. It restarts T3 Code there, so ask before. */
  readonly changeTrack: (environmentId: EnvironmentId, to: ReleaseTrack) => Promise<Result>;
  readonly close: () => void;
}

export interface SshHost {
  /** What `ssh` calls it. Goes to `addSsh` as it is. */
  readonly name: string;
  readonly address: string;
  readonly from: "config" | "known hosts";
}

/** `ssh` needs a password or the passphrase of a key. */
export interface SshQuestion {
  readonly id: string;
  /** "user@host". */
  readonly destination: string;
  readonly prompt: string;
  /** Above 1 the last answer was wrong. */
  readonly attempt: number;
}

export interface MachinesArea {
  readonly machines: () => MachineList;
  readonly setPullRequestSharing: (
    environmentId: EnvironmentId,
    allowed: PullRequestSharing,
  ) => Promise<Result>;
  readonly sshHosts: () => Promise<
    { readonly ok: true; readonly hosts: ReadonlyArray<SshHost> } | Failure
  >;
  /**
   * Finds T3 Code on `host` (an alias, `user@host`, `host:port` or `ssh://…`) and saves the machine. When it does not run
   * there it asks before it starts or installs it. A first install takes minutes.
   */
  readonly addSsh: (host: string) => Setup;
  /** Open for a new machine, and whenever a saved one connects again. Oldest first. */
  readonly sshQuestions: Signal<{ readonly questions: ReadonlyArray<SshQuestion> }>;
  /** The answer goes to `ssh` and is not kept. null stops the connection. */
  readonly answerSsh: (id: string, answer: string | null) => void;
}
