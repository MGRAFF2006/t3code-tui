import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Overview } from "./types.ts";

export function webPageOf(
  { hosts }: Overview,
  environmentId: EnvironmentId,
  path: string,
): string | null {
  const web = hosts.find((host) => host.environmentId === environmentId)?.web ?? null;
  return web === null ? null : new URL(path, web).href;
}
