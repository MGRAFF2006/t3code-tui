/** What the client knows of SSH before anybody uses it. The rest loads with the first machine behind it, never at the start. */
import { ClientCapabilities } from "@t3tools/client-runtime/platform";
import type { SshPasswordPrompt } from "@t3tools/ssh/auth";
import { SshPasswordPromptError } from "@t3tools/ssh/errors";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { createSignal } from "../../signal.ts";
import type { Signal } from "../../types.ts";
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

export const layerSsh = (folder: string, questions: SshQuestions) =>
  Layer.effect(
    ClientCapabilities.SshEnvironmentGateway,
    Effect.gen(function* () {
      const scope = yield* Effect.scope;
      const gateway = yield* Effect.cached(
        Effect.promise(() => import("./ssh-gateway.ts")).pipe(
          Effect.flatMap(({ layerGateway }) =>
            Layer.buildWithScope(layerGateway(folder, questions), scope),
          ),
          Effect.map(Context.get(ClientCapabilities.SshEnvironmentGateway)),
        ),
      );
      const context =
        yield* Effect.context<
          Layer.Services<ReturnType<typeof import("./ssh-gateway.ts").layerGateway>>
        >();
      return ClientCapabilities.SshEnvironmentGateway.of({
        provision: Effect.fn("TuiSsh.provision")(function* (target, expected) {
          return yield* (yield* gateway).provision(target, expected);
        }, Effect.provide(context)),
        prepare: Effect.fn("TuiSsh.prepare")(function* (input) {
          return yield* (yield* gateway).prepare(input);
        }, Effect.provide(context)),
        disconnect: Effect.fn("TuiSsh.disconnect")(function* (target) {
          yield* (yield* gateway).disconnect(target);
        }, Effect.provide(context)),
      });
    }),
  );
