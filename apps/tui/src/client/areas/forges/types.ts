/** How a machine is signed in to GitHub, GitLab and the like, and which of several accounts it uses where. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Result, Signal } from "../../types.ts";
import type { KeptSecret, NewSecret } from "../agent-settings/types.ts";
import type { SignIn } from "../providers/types.ts";

/** One address of a forge, such as `github.com`, with the accounts of its program on that machine. */
export interface ForgeHost {
  readonly host: string;
  /** Off: T3 uses no account there. */
  readonly on: boolean;
  /** Signed in and usable. */
  readonly accounts: ReadonlyArray<string>;
  /** Signed in once, and refused now. */
  readonly broken: ReadonlyArray<string>;
  /** Somebody chose this one. null: the one the program has as its active one. */
  readonly chosen: string | null;
  readonly active: string | null;
  /** Why the choice does not count, if so. */
  readonly note: string | null;
  /** A variable of the server holds a token for it, such as `GH_TOKEN`. It counts before every account. */
  readonly variable: string | null;
  /** Exceptions for one owner or one `owner/name`. */
  readonly rules: ReadonlyArray<{
    readonly kind: "owner" | "repository";
    readonly name: string;
    readonly account: string;
  }>;
  /** Exceptions are possible: the forge knows them and there is more than one account. */
  readonly takesRules: boolean;
  /** Of the projects on that machine, those without an exception. */
  readonly owners: ReadonlyArray<string>;
  readonly repositories: ReadonlyArray<string>;
}

/** A token for one address, or a login detail of a forge without a program of its own, such as Bitbucket. */
export interface ForgeLogin {
  /** The host, or the name of the field. */
  readonly id: string;
  readonly label: string;
  readonly explanation: string | null;
  readonly example: string | null;
  readonly now: KeptSecret | { readonly kind: "text"; readonly value: string };
}

export interface Forge {
  readonly kind: string;
  /** "GitHub" */
  readonly name: string;
  readonly state: "ready" | "not signed in" | "off" | "missing" | "unknown";
  /** "2.83.2 · Signed in as someone" */
  readonly line: string;
  readonly detail: string | null;
  readonly hosts: ReadonlyArray<ForgeHost>;
  readonly logins: ReadonlyArray<ForgeLogin>;
  /** A token works here. null where only `logins` do. It counts before every other sign-in. */
  readonly token: {
    /** The address to begin with. */
    readonly host: string | null;
    /** `gh auth login`, the way without T3. */
    readonly command: string;
    /** "read access to code, and write access to pull requests" */
    readonly needs: string;
  } | null;
  /** T3's own app on the forge, with more room for requests than a token. */
  readonly app: {
    readonly name: string;
    readonly host: string;
    readonly signedIn: boolean;
    /** Signed in, but the token counts. */
    readonly overruled: boolean;
    /** Where an organization lets it in, and where it is taken back. */
    readonly installPage: string;
    readonly managePage: string;
  } | null;
}

export interface ForgesState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** Why nothing can be changed here, if so. */
  readonly locked: string | null;
  readonly forges: ReadonlyArray<Forge>;
}

export interface Forges extends Signal<ForgesState> {
  turnHost(kind: string, host: string, on: boolean): Promise<Result>;
  /** null follows the program on that machine again. */
  chooseAccount(kind: string, host: string, account: string | null): Promise<Result>;
  /** null takes the exception away. */
  setRule(
    kind: string,
    host: string,
    rule: { readonly kind: "owner" | "repository"; readonly name: string },
    account: string | null,
  ): Promise<Result>;
  /** A token by its host, or a login by its id. null takes it away. Text and secrets alike. */
  setLogin(kind: string, id: string, value: NewSecret | null): Promise<Result>;
  /** Where a token for this host is made. */
  tokenPage(kind: string, host: string): Promise<string | null>;
  signOutApp(kind: string): Promise<Result>;
  /** Asks the programs on the machine again. Takes seconds. */
  refresh(): void;
  close(): void;
}

/** As whom comments, reviews and merges for the repository of one project go out. */
export interface RepositoryAccount {
  readonly loading: boolean;
  /** null: the project has no repository on a forge. */
  readonly repository: {
    /** "judo-club/scoreboard" */
    readonly name: string;
    readonly host: string;
    /** `kind` and `name` of its `Forge`. */
    readonly forge: string;
    readonly forgeName: string;
  } | null;
  /**
   * The account T3 itself says it acts as there, by asking the forge with what it would use. Never worked out here. null while
   * it is asked, and where T3 does not tell: only GitHub answers so far. `problem` says why it could not be asked.
   */
  readonly account: string | null;
  readonly asking: boolean;
  readonly problem: string | null;
  /**
   * What decided it, by the settings of the machine. `chosen` is the account of the host, `active` the one its program has as
   * the active one. null when T3's answer does not fit to them, so nothing wrong is said.
   */
  readonly because:
    | "token"
    | "app"
    | "variable"
    | "repository"
    | "owner"
    | "chosen"
    | "active"
    | "off"
    | "nothing"
    | null;
  /** Of what decided it: the exception, the variable, the app, or the host. */
  readonly name: string;
  /** Whether T3's app gets at it. Where it does not, an account is used. null: not signed in, or not known yet. */
  readonly appReaches: boolean | null;
  /** How Git gets there, by its remote. T3's choice of an account does not count for clone, fetch and push. */
  readonly pushes: "ssh" | "https" | null;
}

export interface RepositoryAccountHandle extends Signal<RepositoryAccount> {
  readonly close: () => void;
}

export interface ForgeArea {
  /** Asks a forge only when T3's app is signed in, whether it gets at this repository. */
  repositoryAccount(environmentId: EnvironmentId, projectId: ProjectId): RepositoryAccountHandle;
  forges(environmentId: EnvironmentId): Forges;
  /** With T3's app: a page and a code, like `signInAgent`. Only for a forge with `app`. */
  signInForge(environmentId: EnvironmentId, kind: string): SignIn;
}
