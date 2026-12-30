/** What `ssh` on this machine knows of others. */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { resolveSshTarget } from "@t3tools/ssh/command";
import { discoverSshHosts } from "@t3tools/ssh/config";
import * as Effect from "effect/Effect";
import type { SshHost } from "./types.ts";

export const resolveHost = (alias: string) =>
  resolveSshTarget(alias).pipe(Effect.provide(NodeServices.layer));

export const knownHosts = (): Promise<ReadonlyArray<SshHost> | null> =>
  Effect.runPromise(
    discoverSshHosts({}).pipe(
      Effect.map((hosts) =>
        hosts.map(({ alias, hostname, port, source }): SshHost => ({
          name: port === null ? alias : `${alias.includes(":") ? `[${alias}]` : alias}:${port}`,
          address: hostname,
          from: source === "ssh-config" ? "config" : "known hosts",
        })),
      ),
      Effect.orElseSucceed(() => null),
      Effect.provide(NodeServices.layer),
    ),
  );
