/** What the client knows of SSH before anybody uses it. The rest loads with the first machine behind it, never at the start. */
import type { ConnectionAttemptError } from "@t3tools/client-runtime/connection";
import { ClientCapabilities } from "@t3tools/client-runtime/platform";
import type { DesktopSshEnvironmentTarget } from "@t3tools/contracts/ipc";
import type { SshPasswordPrompt } from "@t3tools/ssh/auth";
import { SshPasswordPromptError } from "@t3tools/ssh/errors";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { createSignal } from "../../signal.ts";
import type { Signal } from "../../types.ts";
import type { Remote } from "../known/remote.ts";
import type { SshQuestion } from "./types.ts";

export interface SshQuestions {
  readonly signal: Signal<{ readonly questions: ReadonlyArray<SshQuestion> }>;
  readonly answer: (id: string, answer: string | null) => void;
  readonly service: SshPasswordPrompt["Service"];
}

const cancelled = (destination: string) =>
  new SshPasswordPromptError({ message: `Signing in to ${destination} was cancelled.` });

export function createSshQuestions(): SshQuestions {
  const signal = createSignal<{ readonly questions: ReadonlyArray<SshQuestion> }>({
    questions: [],
  });
  let asked = 0;
  const waiting = new Map<string, (answer: string | null) => void>();
  const drop = (id: string) => {
    waiting.delete(id);
    const { questions } = signal.get();
    if (questions.some((question) => question.id === id))
      signal.set({ questions: questions.filter((question) => question.id !== id) });
  };
  return {
    signal,
    answer: (id, answer) => waiting.get(id)?.(answer),
    service: {
      isAvailable: true,
      request: ({ destination, prompt, attempt }) =>
        Effect.callback<string | null, SshPasswordPromptError>((resume) => {
          const id = `ssh-${(asked += 1)}`;
          waiting.set(id, (answer) => {
            drop(id);
            resume(answer === null ? Effect.fail(cancelled(destination)) : Effect.succeed(answer));
          });
          signal.set({
            questions: [...signal.get().questions, { id, destination, prompt, attempt }],
          });
          return Effect.sync(() => drop(id));
        }),
    },
  };
}

/** What was found on a machine, and the tunnel to T3 Code there when it runs. */
export interface SshLook {
  readonly remote: Remote | null;
  readonly tunnel: { readonly httpBaseUrl: string; readonly claim: string | null } | null;
}

/** Looks at a machine before it is saved. It only looks: installing and starting need `allowStart` and `provision`. */
export class SshFinder extends Context.Service<
  SshFinder,
  {
    readonly look: (
      target: DesktopSshEnvironmentTarget,
    ) => Effect.Effect<SshLook, ConnectionAttemptError>;
    /** A one-time code for T3 Code that runs there. */
    readonly code: (
      target: DesktopSshEnvironmentTarget,
    ) => Effect.Effect<string, ConnectionAttemptError>;
    readonly release: (claim: string) => Effect.Effect<void>;
    /** A person said yes to this version, also for later. null takes it back. Comes back with what counted before. */
    readonly allowStart: (
      target: DesktopSshEnvironmentTarget,
      version: string | null,
    ) => Effect.Effect<string | null, ConnectionAttemptError>;
  }
>()("@t3tools/tui/client/areas/machines/ssh/SshFinder") {}

export const layerSsh = (folder: string, questions: SshQuestions) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const scope = yield* Effect.scope;
      const services = yield* Effect.cached(
        Effect.promise(() => import("./ssh-gateway.ts")).pipe(
          Effect.flatMap(({ layerGateway }) =>
            Layer.buildWithScope(layerGateway(folder, questions), scope),
          ),
        ),
      );
      const context =
        yield* Effect.context<
          Layer.Services<ReturnType<typeof import("./ssh-gateway.ts").layerGateway>>
        >();
      const gateway = Effect.map(services, Context.get(ClientCapabilities.SshEnvironmentGateway));
      const finder = Effect.map(services, Context.get(SshFinder));
      return Context.make(
        ClientCapabilities.SshEnvironmentGateway,
        ClientCapabilities.SshEnvironmentGateway.of({
          provision: Effect.fn("TuiSsh.provision")(function* (target, expected) {
            return yield* (yield* gateway).provision(target, expected);
          }, Effect.provide(context)),
          prepare: Effect.fn("TuiSsh.prepare")(function* (input) {
            return yield* (yield* gateway).prepare(input);
          }, Effect.provide(context)),
          disconnect: Effect.fn("TuiSsh.disconnect")(function* (target) {
            yield* (yield* gateway).disconnect(target);
          }, Effect.provide(context)),
        }),
      ).pipe(
        Context.add(
          SshFinder,
          SshFinder.of({
            look: Effect.fn("TuiSsh.look")(function* (target) {
              return yield* (yield* finder).look(target);
            }, Effect.provide(context)),
            code: Effect.fn("TuiSsh.code")(function* (target) {
              return yield* (yield* finder).code(target);
            }, Effect.provide(context)),
            release: Effect.fn("TuiSsh.release")(function* (claim) {
              yield* (yield* finder).release(claim);
            }, Effect.provide(context)),
            allowStart: Effect.fn("TuiSsh.allowStart")(function* (target, version) {
              return yield* (yield* finder).allowStart(target, version);
            }, Effect.provide(context)),
          }),
        ),
      );
    }),
  );
