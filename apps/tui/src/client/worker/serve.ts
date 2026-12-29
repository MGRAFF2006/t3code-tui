/** The worker's side: opens what the interface asks for, and sends what changed. */
import type { Signal } from "../types.ts";
import { createSending } from "./changes.ts";
import type { FromWorker, LiveClient, ToWorker, Watched, WatchedName } from "./protocol.ts";

type Closable = Signal<object> & { readonly close?: () => void };

/** A list on its own crosses as the only field of a state. */
const boxed = <A>(source: Signal<A>): Closable => ({
  get: () => ({ value: source.get() }),
  subscribe: source.subscribe,
});

const OPEN: {
  readonly [Name in WatchedName]: (client: LiveClient, ...args: Watched[Name]) => Closable;
} = {
  overview: (client) => client.overview,
  older: (client) => client.older,
  thread: (client, ref) => client.open(ref),
  models: (client, environmentId, projectId) => boxed(client.modelsFor(environmentId, projectId)),
  search: (client) => client.search(),
  suggest: (client, target) => client.suggest(target),
  diff: (client, ref, source, options) => client.diff(ref, source, options),
  git: (client, place) => client.git(place),
};

export function serve(client: LiveClient, post: (message: FromWorker) => void) {
  const open = new Map<number, { readonly target: Closable; readonly stop: () => void }>();

  const watch = (id: number, name: WatchedName, args: ReadonlyArray<unknown>) => {
    const start = OPEN[name] as (client: LiveClient, ...args: ReadonlyArray<unknown>) => Closable;
    const target = start(client, ...args);
    const changeOf = createSending();
    const send = () => post({ type: "state", watch: id, change: changeOf(target.get()) });
    const stops = [target.subscribe(send)];
    send();
    if ("models" in target) {
      const { models } = target as unknown as ReturnType<LiveClient["open"]>;
      const sendModels = () => post({ type: "models", watch: id, models: models.get() });
      stops.push(models.subscribe(sendModels));
      sendModels();
    }
    open.set(id, {
      target,
      stop: () => {
        for (const stop of stops) stop();
        target.close?.();
      },
    });
  };

  return (message: ToWorker) => {
    switch (message.type) {
      case "watch":
        return watch(message.watch, message.name, message.args);
      case "unwatch":
        open.get(message.watch)?.stop();
        return void open.delete(message.watch);
      case "call": {
        const target = message.watch === null ? client : open.get(message.watch)?.target;
        const method = target && (target as unknown as Record<string, unknown>)[message.method];
        if (typeof method !== "function")
          return post({ type: "answer", call: message.call, value: undefined });
        void new Promise((resolve) => resolve(method(...message.args))).then(
          (value) => post({ type: "answer", call: message.call, value }),
          () => post({ type: "failed", call: message.call }),
        );
      }
    }
  };
}
