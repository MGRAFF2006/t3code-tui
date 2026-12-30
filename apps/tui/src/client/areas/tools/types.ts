/** What T3 gives its agents besides their own tools: MCP servers and skills. And which tools never ask again. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal } from "../../types.ts";

export interface ToolServer {
  readonly id: string;
  readonly name: string;
  /**
   * `machine`: T3 gives it to every agent there. `project`: only to agents of this project. `agent`: an agent has it in its
   * own configuration, which T3 never writes; it can only be kept out of T3's threads.
   */
  readonly from: "machine" | "project" | "agent";
  readonly kind: "command" | "address";
  /** Its command line or address, never a secret. */
  readonly where: string;
  readonly on: boolean;
  /** The project turned the machine's server on or off for itself. `followMachine` takes that back. */
  readonly switchedHere: boolean;
  /** Whether it is on for the machine, where the project says it for itself. */
  readonly onMachine: boolean;
  /**
   * `failed` when an agent could not start it or nothing answered. `untried`: it is on, and nobody knows whether it works,
   * because T3 only asks addresses. A command shows that when an agent starts it.
   */
  readonly state: "ready" | "untried" | "off" | "needs sign-in" | "failed" | "checking";
  /** Why, or how it signs in, in one sentence. */
  readonly note: string | null;
  /** T3 holds a sign-in for it. */
  readonly signedIn: boolean;
  /** The agents that have it in their own configuration, such as "Claude". */
  readonly agents: ReadonlyArray<string>;
  readonly can: {
    readonly turn: boolean;
    readonly edit: boolean;
    readonly remove: boolean;
    readonly signIn: boolean;
    /** Give the server of an agent to all of them: `form` fills it in, `save` with no id adds it. */
    readonly share: boolean;
  };
}

/** A variable of a command or a header of an address. */
export interface ServerValue {
  readonly name: string;
  /** Empty when it is a secret that is saved already; leave it empty to keep that. */
  readonly value: string;
  readonly secret: boolean;
  /** The name a saved secret has now. Keep it when the name changes, so that the secret moves along. */
  readonly saved: string | null;
}

export interface ServerForm {
  readonly name: string;
  readonly kind: "command" | "address";
  readonly command: string;
  readonly arguments: ReadonlyArray<string>;
  readonly url: string;
  /** `${NAME}` in a value reads it from the machine's own variables. */
  readonly values: ReadonlyArray<ServerValue>;
  /** Only for a command. Otherwise an agent starts it when it first needs it. */
  readonly everySession: boolean;
  /** For an address whose sign-in does not let T3 register itself. The secret like `ServerValue.value`. */
  readonly client: {
    readonly id: string;
    readonly secret: string;
    readonly secretSaved: boolean;
    readonly issuer: string;
    readonly tokenEndpoint: string;
  } | null;
}

export interface ToolSkill {
  readonly name: string;
  readonly description: string | null;
  /** The agents that can load it. */
  readonly agents: ReadonlyArray<string>;
  readonly on: boolean;
  readonly switchedHere: boolean;
}

/** Somebody chose "always" for a tool of T3 that Codex asked about. */
export interface ToolApproval {
  readonly id: string;
  /** `create_threads` */
  readonly tool: string;
  /** What it does: "Create T3 threads". Its name again for one this client does not know. */
  readonly title: string;
  readonly agent: string;
  readonly projectTitle: string;
}

export interface ToolsState {
  readonly loading: boolean;
  readonly problem: string | null;
  readonly servers: ReadonlyArray<ToolServer>;
  readonly skills: ReadonlyArray<ToolSkill>;
  readonly approvals: ReadonlyArray<ToolApproval>;
  /** Why no server can be added, changed or signed in, if so. */
  readonly serversLocked: string | null;
  /** Why skills and approvals cannot be changed, if so. */
  readonly locked: string | null;
}

export interface Tools extends Signal<ToolsState> {
  turnServer(id: string, on: boolean): Promise<Result>;
  turnSkill(name: string, on: boolean): Promise<Result>;
  /** The project does as the machine does again. */
  followMachine(what: "server" | "skill", name: string): Promise<Result>;
  /** What stands in the form for a server that is there. null for a new one gives an empty form. */
  form(id: string | null): Promise<{ readonly ok: true; readonly form: ServerForm } | Failure>;
  /** `id` null adds one, to the project when this is one's page. New sessions of agents get it. */
  save(id: string | null, form: ServerForm): Promise<Result>;
  /** Signs out as well, unless something else uses that sign-in. Ask before. */
  remove(id: string): Promise<Result>;
  /** The page to open in a browser. It ends at an address on this computer that does not load. */
  signIn(id: string): Promise<{ readonly ok: true; readonly url: string } | Failure>;
  /** The whole address at which the browser ended. It holds a key, so it is kept nowhere. */
  finishSignIn(id: string, address: string): Promise<Result>;
  signOut(id: string): Promise<Result>;
  /** The agent asks again the next time. */
  forgetApproval(id: string): Promise<Result>;
  refresh(): void;
  close(): void;
}

export interface ToolArea {
  tools(environmentId: EnvironmentId, projectId?: ProjectId): Tools;
}
