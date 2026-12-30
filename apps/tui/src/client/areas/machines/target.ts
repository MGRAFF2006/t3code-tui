import type { DesktopSshEnvironmentTarget } from "@t3tools/contracts/ipc";

/**
 * What a person types for a machine behind SSH: an alias, `user@host`, `host:22`, `[::1]:22` or `ssh://…`. The rule is
 * `parseManualDesktopSshTarget` in apps/web, which no package shares.
 */
export function parseSshTarget(input: string): DesktopSshEnvironmentTarget | string {
  const uri = /^ssh:\/\/(.*?)\/?$/iu.exec(input.trim());
  const text = uri?.[1] ?? input.trim();
  const at = text.lastIndexOf("@");
  const user = at > 0 ? text.slice(0, at).trim() : "";
  const rest = text.slice(at > 0 ? at + 1 : 0).trim();
  const parts = /^(?:\[([^\]]+)\]|([^:]+))(?::(\d+))?$/u.exec(rest);
  const digits = parts?.[3];
  const hostname = (parts?.[1] ?? parts?.[2] ?? rest).trim();
  if (hostname === "" || /\s/u.test(hostname) || hostname.startsWith("-"))
    return "Enter a host, such as user@machine.";
  const port = digits === undefined ? null : Number(digits);
  if (port !== null && (port < 1 || port > 65_535)) return "The port must be between 1 and 65535.";
  let username: string | null = user === "" ? null : user;
  try {
    if (uri && username !== null) username = decodeURIComponent(username);
  } catch {
    // A user name with a plain percent sign is taken as it is.
  }
  return { alias: hostname, hostname, username, port };
}
