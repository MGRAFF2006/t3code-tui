/** Machines this client could use and does not yet: another machine knows them, or this computer's `ssh` does. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForgetResult, Signal } from "../../types.ts";

export type KnownWay =
  /** T3 Code on `through` has a link to it and can ask it for access. */
  | {
      readonly kind: "link";
      readonly through: EnvironmentId;
      /** "laptop" */
      readonly throughLabel: string;
    }
  | {
      readonly kind: "ssh";
      /** What `ssh` calls it. */
      readonly host: string;
      readonly address: string;
      /** From ~/.ssh/config, or only from a connection somebody made before. */
      readonly from: "config" | "used before";
    };

export interface KnownMachine {
  /** Goes into `connectKnown`. The same while the machine is known. */
  readonly id: string;
  /** What another machine calls it, otherwise its name for `ssh`. */
  readonly name: string;
  /**
   * The best first. The same machine under two ways is one row where the names or addresses say so; only connecting tells
   * for certain. Empty for one of `before` that nothing else knows: only a link from `t3 pair` helps there.
   */
  readonly ways: ReadonlyArray<KnownWay>;
  /** This program was connected to it once and has no access any more. It is among the saved machines too, `blocked`. */
  readonly before: boolean;
}

/** It was connected over SSH, but its address is plain http outside of this computer and of Tailscale. */
export interface InClear {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  /** What `ssh` calls it. */
  readonly host: string;
  readonly address: string;
}

export interface KnownMachinesState {
  readonly loading: boolean;
  /** Without those that work here already. Those had once or known by a T3 first, then those only `ssh` knows. */
  readonly machines: ReadonlyArray<KnownMachine>;
  /** Not among `machines`: they work here. */
  readonly inClear: ReadonlyArray<InClear>;
}

export interface KnownMachines extends Signal<KnownMachinesState> {
  /** Reads the SSH configuration again. Links come by themselves. Nothing is contacted. */
  readonly refresh: () => void;
  /**
   * For one of `inClear`: signs in through SSH, forgets the plain address and ends the old sign-in. Drafts stay. `ssh` can
   * ask for a password meanwhile. When it fails, everything is as it was.
   */
  readonly toTunnel: (environmentId: EnvironmentId) => Promise<ForgetResult>;
  readonly close: () => void;
}

/** One thing that was done, in the order it was. The last one runs while the state is `running`. */
export interface SetupStep {
  readonly way: "link" | "ssh";
  /** "Asking laptop for access to homelab-dev" */
  readonly words: string;
  readonly state: "running" | "done" | "failed";
  /** Why it failed, in one sentence, with what to do where there is something. */
  readonly reason: string | null;
}

/** T3 Code is there and does not run, or is not there. Nothing is started or installed on another machine without a yes. */
export type SetupQuestion = StartQuestion | AnewQuestion;

/** What answers has the name of the machine and another id. It was set up anew, or another machine is called the same. */
export interface AnewQuestion {
  readonly kind: "anew";
  /** "homelab-dev" */
  readonly machine: string;
  /** What `ssh` calls the host that leads there. */
  readonly host: string;
}

export interface StartQuestion {
  /** `install` downloads it first and starts it then. */
  readonly kind: "start" | "install";
  /** "judo-pi" */
  readonly machine: string;
  /** What runs there after a yes: "t3 serve". It goes on running, and is started again when this program connects later. */
  readonly command: string;
  /** Of the T3 Code there, or of the one that is downloaded. */
  readonly version: string;
  /** Threads and projects of a T3 Code are there, whether or not it is. */
  readonly hasData: boolean;
  /** Where it goes, only for `install`: "~/.t3/runtime/versions/0.1.18". */
  readonly folder: string | null;
}

export type SetupFailureKind =
  /** This client may not ask the T3 in between for access. Nothing was tried. */
  | "no right"
  /** The T3 in between has no link there any more, or it ran out. */
  | "not linked"
  /** Its link is too narrow to give access to somebody else. */
  | "narrow link"
  /** The machine does not let others give access: turned off there, or a policy. */
  | "refused"
  /** T3 there is from before this. */
  | "old there"
  /** The T3 in between does not reach it. */
  | "out of its reach"
  /** Access was there, but no address answers from this computer. */
  | "no answer"
  /** Another machine answers at the address. The access was not sent there. */
  | "other machine"
  /** T3 there and this program do not speak the same version. `older` says which one to update. */
  | "versions"
  /** What `ssh` said. */
  | "ssh"
  /** T3 Code runs there and gave no access, or nothing could be started. */
  | "no access"
  | "other";

export interface SetupFailure {
  readonly kind: SetupFailureKind;
  /** All of it in words, one or two sentences. */
  readonly text: string;
  /** Those that were tried, for `no answer` and `other machine`. */
  readonly addresses: ReadonlyArray<string>;
  readonly older: "there" | "here" | null;
  /** The ways that are left and can work, the best first. `by link` is what `t3 pair` prints there. */
  readonly left: ReadonlyArray<"link" | "ssh" | "by link">;
}

export interface SetupState {
  readonly state: "running" | "asks" | "done" | "failed" | "cancelled";
  readonly steps: ReadonlyArray<SetupStep>;
  /** Only while `asks`. */
  readonly question: SetupQuestion | null;
  /** Only after `failed`. The reasons of the steps before it stand in `steps`. */
  readonly failure: SetupFailure | null;
  /** Only after `done`. */
  readonly environmentId: EnvironmentId | null;
}

/** `ssh` can ask for a password meanwhile, see `sshQuestions`. */
export interface Setup extends Signal<SetupState> {
  /** To `question`. No ends it as `cancelled`. */
  readonly answer: (yes: boolean) => void;
  readonly cancel: () => void;
  /** Cancels as well, while it runs. */
  readonly close: () => void;
}

export interface KnownArea {
  /** Known, and not saved here. Cheap: a file of this computer, and what connected machines tell anyway. */
  readonly knownMachines: () => KnownMachines;
  /**
   * Gets access, tries every address of this way from here, and saves the machine. Nobody copies a link for it. Without
   * `way` it takes the first one. It never goes from one way to another by itself: `ssh` may want a password.
   */
  readonly connectKnown: (id: string, way?: KnownWay["kind"]) => Setup;
}
