/**
 * What runs on the other machine over SSH, and how its answer is read. Both scripts only look and ask: nothing is
 * installed, started, changed or stopped by them. T3's own launch script does all of that, without a way to say no.
 */
import { compareSemverVersions } from "@t3tools/shared/semver";
import { NAME } from "../../../name.ts";

/** Marks our lines: a login shell can print anything before them. */
const MARK = "T3TUI";
const WAIT_SECONDS = 10;
/** So long another program of that machine may take. */
const LIMIT_SECONDS = 3;

/** The state file is one line of JSON or many. Our keys come before the nested ones. */
const COMMON = `t3_home="\${T3CODE_HOME:-$HOME/.t3}"
state="$t3_home/userdata/server-runtime.json"
field() {
  tr ',{}' '\\n\\n\\n' <"$state" 2>/dev/null |
    sed -n "s/^[[:space:]]*\\"$1\\"[[:space:]]*:[[:space:]]*\\"\\{0,1\\}\\([^\\"]*\\)\\"\\{0,1\\}[[:space:]]*\\$/\\1/p" | head -n 1
}
ours() {
  case "$1" in ''|*[!0-9]*) return 1 ;; esac
  kill -0 "$1" 2>/dev/null || return 1
  owner="$(ps -o uid= -p "$1" 2>/dev/null | tr -d '[:space:]')"
  [ -n "$owner" ] || owner="$(sed -n 's/^Uid:[[:space:]]*\\([0-9]*\\).*/\\1/p' "/proc/$1/status" 2>/dev/null)"
  [ "$owner" = "$(id -u)" ]
}
pid="$(field pid)"
version="$(field serverVersion)"
`;

/** Prints what is there. `answer` is what T3's tunnel wants to know, and only there when T3 Code runs. */
export const FIND_SCRIPT = `printf '\\n'
set -u
{
# Into a file: what a program that was ended had started could hold a pipe open.
limited() {
  into="$(mktemp 2>/dev/null)" || return 0
  "$@" </dev/null >"$into" 2>/dev/null & asked=$!
  { sleep ${LIMIT_SECONDS}; kill -9 "$asked"; } </dev/null >/dev/null 2>&1 & limit=$!
  wait "$asked" 2>/dev/null
  kill "$limit" 2>/dev/null
  cat "$into"; rm -f "$into"
}
say() { printf '${MARK} %s %s\\n' "$1" "$2"; }
${COMMON}
port="$(field port)"
origin="$(field origin)"
answers() {
  if command -v curl >/dev/null 2>&1; then curl -fs --max-time 3 "$origin/.well-known/t3/environment" >/dev/null 2>&1
  elif command -v wget >/dev/null 2>&1; then wget -q -T 3 -t 1 -O /dev/null "$origin/.well-known/t3/environment" >/dev/null 2>&1
  else return 0
  fi
}
say home "$t3_home"
[ "$t3_home" = "$HOME/.t3" ] || say elsewhere yes
say id "$(head -n 1 "$t3_home/userdata/environment-id" 2>/dev/null)"
say version "$version"
if ours "$pid" && [ -n "$port" ]; then
  waited=0
  until answers; do
    if [ "$waited" -ge ${WAIT_SECONDS} ] || ! ours "$pid"; then say silent yes; printf 'T3 Code runs there and does not answer.\\n' >&2; exit 4; fi
    waited=$((waited + 1)); sleep 1
  done
  host="$(field host)"
  say port "$port"
  case "$host" in ''|127.*|localhost|::1) ;; *)
    say open yes
    for address in $(hostname -I 2>/dev/null || ifconfig 2>/dev/null | sed -n 's/^[[:space:]]*inet \\([0-9.]*\\).*/\\1/p'); do say address "$address"; done ;;
  esac
  for tailscale in tailscale /Applications/Tailscale.app/Contents/MacOS/Tailscale; do
    command -v "$tailscale" >/dev/null 2>&1 || continue
    say tailscale "$(limited "$tailscale" status --json --peers=false | tr -d '\\n')"
    say serve "$(limited "$tailscale" serve status --json | tr -d '\\n')"
    break
  done
  inner=
  case "$origin" in *'[::1]'*) inner='"remoteHost":"::1",' ;; esac
  say answer "{\\"remotePort\\":$port,$inner\\"serverKind\\":\\"external\\"}"
  exit 0
fi
t3="$(command -v t3 2>/dev/null || true)"
[ -z "$t3" ] || say command "$("$t3" --version 2>/dev/null | sed -n 's/^t3 v//p' | head -n 1)"
for one in "$HOME/.t3"/runtime/versions/*/t3; do
  [ -x "$one" ] || continue
  folder="\${one%/t3}"
  [ "$(cat "$folder/.install-complete" 2>/dev/null)" = "\${folder##*/}" ] && say installed "\${folder##*/}"
done
# What ran on the data before. A database that a newer one wrote is of no use to an older one, and only T3 can read it.
for one in statev2 state; do [ -s "$t3_home/userdata/$one.sqlite" ] && { say data yes; break; }; done
for one in "$t3_home"/runtime/versions/*/; do one="\${one%/}"; say wrote "\${one##*/}"; done
{
  cat "$t3_home/runtime/service-state.json" 2>/dev/null
  tail -c 200000 "$t3_home/userdata/logs/boot-service.log" 2>/dev/null
} | grep -aoE '(activeVersion": *"|runtime/versions/)[0-9]+[.][0-9]+[.][0-9]+[-.0-9A-Za-z]*' | sed 's|.*["/]||' | sort -u | tail -n 20 |
  while read -r one; do say wrote "$one"; done
printf 'T3 Code does not run there.\\n' >&2
exit 3
}
`;

/**
 * Has the T3 Code that runs there make a one-time access. Its own program comes first: a newer one could change the
 * database below it, which T3 only refuses from 0.1.10 on. The same rule as for this computer in `local-process.ts`.
 */
export const pairScript = (scopes: ReadonlyArray<string>): string => `printf '\\n'
set -u
{
${COMMON}
try() {
  answer="$("$@" auth pairing create --base-dir "$t3_home" --ttl 5m --label '${NAME}' --json ${scopes.map((scope) => `--scope ${scope}`).join(" ")} 2>/dev/null)" ||
    answer="$("$@" auth pairing create --base-dir "$t3_home" --ttl 5m --label '${NAME}' --json 2>/dev/null)" || return 0
  case "$answer" in *'"credential"'*) printf '${MARK} answer %s\\n' "$(printf '%s' "$answer" | tr -d '\\n')"; exit 0 ;; esac
}
strict=no
case "$version" in ''|0.0.*|0.1.[0-9]|0.1.[0-9][!0-9]*) strict=yes ;; esac
fits() {
  [ -x "$1" ] || return 1
  found="$("$1" --version 2>/dev/null | sed -n 's/^t3 v//p' | head -n 1)"
  [ "$found" = "$version" ] || { [ "$strict" = no ] && [ -n "$found" ]; }
}
ours "$pid" || { printf 'T3 Code does not run there any more.\\n' >&2; exit 3; }
program="$(readlink "/proc/$pid/exe" 2>/dev/null || ps -ww -o comm= -p "$pid" 2>/dev/null)"
program="\${program% (deleted)}"
case "$program" in
  */t3) if fits "$program"; then try "$program"; fi ;;
  *)
    if [ -r "/proc/$pid/cmdline" ]; then
      script="$(tr '\\000' '\\n' <"/proc/$pid/cmdline" | grep -E '(^|/)bin\\.[cm]?[jt]s$' | head -n 1)"
      case "$script" in ''|/*) ;; *) script="$(readlink "/proc/$pid/cwd")/$script" ;; esac
      if [ -n "$script" ] && [ -x "$program" ]; then
        if tr '\\000' '\\n' <"/proc/$pid/environ" 2>/dev/null | grep -qx 'ELECTRON_RUN_AS_NODE=1'; then try env ELECTRON_RUN_AS_NODE=1 "$program" "$script"
        else try "$program" "$script"
        fi
      fi
    fi ;;
esac
for program in "$t3_home/runtime/versions/$version/t3" "$t3_home/bin/t3" "$(command -v t3 2>/dev/null || true)"; do
  if [ -n "$program" ] && fits "$program"; then try "$program"; fi
done
printf 'T3 Code runs there and gave no access. Restart it there, or run t3 pair and use its link.\\n' >&2
exit 5
}
`;

/**
 * What T3's tunnel gets of all that was printed: it takes the first {} it finds for its answer, and a login shell, a greeting
 * or Tailscale can print such as well. T3's own script ends with its answer.
 */
export function answerOf(output: string, script: "ours" | "of T3"): string {
  const lines = output.split("\n").map((line) => line.trim());
  const start = script === "ours" ? `${MARK} answer {` : "{";
  const line = lines.findLast((each) => each.startsWith(start) && each.endsWith("}"));
  return line === undefined ? "" : `${line.slice(start.length - 1)}\n`;
}

export interface Remote {
  /** What came of the look. `silent`: it runs and does not answer. */
  readonly state: "runs" | "silent" | "idle";
  readonly environmentId: string | null;
  readonly version: string | null;
  /** The program that would be started, or null when none is there. */
  readonly idleVersion: string | null;
  /** Threads and projects are there. */
  readonly hasData: boolean;
  /** The newest T3 Code that is known to have run on that data, as far as that can be told without opening it. */
  readonly wrote: string | null;
  /** Its files are not in `~/.t3`, where alone T3's launch script starts one. */
  readonly elsewhere: boolean;
  /** Where it could be reached from other computers, the best first. Nobody has tried them. */
  readonly addresses: ReadonlyArray<string>;
}

const parse = (text: string | undefined): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const inUrl = (host: string) => (host.includes(":") ? `[${host}]` : host);

/** Addresses behind Tailscale: those that it serves over https, then the machine itself. */
function tailnet(
  status: string | undefined,
  serve: string | undefined,
  port: string,
  open: boolean,
) {
  const { DNSName, TailscaleIPs } = (parse(status).Self ?? {}) as {
    readonly DNSName?: unknown;
    readonly TailscaleIPs?: unknown;
  };
  const web = (parse(serve).Web ?? {}) as Record<
    string,
    { readonly Handlers?: Record<string, { readonly Proxy?: unknown }> }
  >;
  const served = Object.entries(web).flatMap(([at, { Handlers }]) => {
    const proxy = Handlers?.["/"]?.Proxy;
    if (typeof proxy !== "string" || !URL.canParse(proxy) || new URL(proxy).port !== port)
      return [];
    return [`https://${at.replace(/:443$/u, "")}`];
  });
  const own = [
    ...(typeof DNSName === "string" && DNSName !== "" ? [DNSName.replace(/\.$/u, "")] : []),
    ...(Array.isArray(TailscaleIPs) ? TailscaleIPs.filter((ip) => typeof ip === "string") : []),
  ];
  return [...served, ...(open ? own.map((host) => `http://${inUrl(host)}:${port}`) : [])];
}

const newest = (versions: ReadonlyArray<string | undefined>): string | null =>
  versions
    .filter((one) => one !== undefined && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u.test(one))
    .toSorted((a, b) => compareSemverVersions(b!, a!))[0] ?? null;

/** Which T3 Code can start there: the one that is there, unless a newer one has run on the data. Never one older than that. */
export function offerFor(
  { idleVersion, wrote }: Pick<Remote, "idleVersion" | "wrote">,
  ours: string,
): { readonly version: string; readonly installs: boolean } {
  return idleVersion !== null && (wrote === null || compareSemverVersions(idleVersion, wrote) >= 0)
    ? { version: idleVersion, installs: false }
    : { version: newest([ours, wrote ?? undefined]) ?? ours, installs: true };
}

/** null when our script did not run at all. `sshHost` is how `ssh` reached it, which other programs may use as well. */
export function readRemote(output: string, sshHost: string | null = null): Remote | null {
  const said = output.split("\n").flatMap((line) => {
    const match = new RegExp(`^${MARK} (\\w+) ?(.*)$`, "u").exec(line.trimEnd());
    return match ? [[match[1]!, match[2]!] as const] : [];
  });
  if (said.length === 0) return null;
  const one = (name: string) => said.find(([key]) => key === name)?.[1] || undefined;
  const all = (name: string) =>
    said.flatMap(([key, value]) => (key === name && value ? [value] : []));
  const port = one("port");
  const open = one("open") !== undefined;
  return {
    state: port !== undefined ? "runs" : one("silent") !== undefined ? "silent" : "idle",
    environmentId: one("id") ?? null,
    version: one("version") ?? null,
    idleVersion: newest([one("command"), ...all("installed")]),
    hasData: one("data") !== undefined,
    wrote: newest([one("version"), ...all("wrote")]),
    elsewhere: one("elsewhere") !== undefined,
    addresses:
      port === undefined
        ? []
        : [
            ...new Set([
              ...tailnet(one("tailscale"), one("serve"), port, open),
              ...(open
                ? [...(sshHost === null ? [] : [sshHost]), ...all("address")]
                    .filter((host) => !/^(?:127\.|::1$|localhost$|172\.1[789]\.)/u.test(host))
                    .map((host) => `http://${inUrl(host)}:${port}`)
                : []),
            ]),
          ],
  };
}
