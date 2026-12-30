/** The forges a machine knows, as rows. Pure. */
import {
  hostAccountSettings,
  hostAccountsNote,
} from "@t3tools/client-runtime/source-control-accounts";
import {
  readHostCredentialSettings,
  sourceControlClients,
  sourceControlProviderName,
} from "@t3tools/client-runtime/source-control-clients";
import { sourceControlCredentials } from "@t3tools/client-runtime/source-control-credentials";
import {
  sourceControlHostRows,
  type SourceControlEnvironment,
  sourceControlItemStatus,
} from "@t3tools/client-runtime/source-control-hosts";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import type { SourceControlDiscoveryResult } from "@t3tools/contracts/sourceControl";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { mSource } from "gt-i18n";
import { isSecretReference } from "@t3tools/contracts/settingsSecretValue";
import { keptOf } from "../agent-settings/view.ts";
import type { Forge } from "./types.ts";

const STATES = {
  ready: "ready",
  "signed-out": "not signed in",
  off: "off",
  missing: "missing",
  unverified: "unknown",
  failed: "unknown",
  checking: "unknown",
} as const;

export function forgesOf(
  environment: SourceControlEnvironment,
  discovery: SourceControlDiscoveryResult,
  identities: ReadonlyArray<RepositoryIdentity | null | undefined>,
): ReadonlyArray<Forge> {
  const { settings } = environment.serverConfig;
  return sourceControlHostRows(
    [environment],
    new Map([[environment.environmentId, AsyncResult.success(discovery)]]),
  ).flatMap(({ kind, label, cells }): ReadonlyArray<Forge> => {
    const [cell] = cells;
    const item = cell?.item;
    const definition = sourceControlClients.find(kind);
    if (!cell || !item || !definition) return [];
    const { line, details } = sourceControlItemStatus(item, settings, mSource);
    const { credentials } = definition;
    const { hosts, tokens, signIns } = readHostCredentialSettings(settings, kind);
    // Only a machine that is set up for the app offers it.
    const app = item.appSignIn === true ? credentials?.appSignIn : undefined;
    const appHost = app?.hosts[0] ?? "";
    return [
      {
        kind,
        name: sourceControlProviderName(kind, label),
        state: STATES[cell.state],
        line,
        detail: details,
        hosts: credentials
          ? hostAccountSettings(definition, hosts, item.auth, identities).map((one) => ({
              host: one.group.host,
              on: one.enabled,
              accounts: one.group.selectable,
              broken: one.group.broken.map(({ account }) => account),
              chosen: one.pinned,
              active: one.group.activeAccount,
              note: hostAccountsNote(one, credentials.cliName, mSource) ?? null,
              variable: one.group.environmentVariable,
              rules: one.overrides,
              takesRules: one.showOverrides,
              owners: one.candidates.owners,
              repositories: one.candidates.repositories,
            }))
          : [],
        logins: sourceControlCredentials(settings, definition).map((one) => ({
          id: one.id,
          label: one.label,
          explanation: one.description ?? null,
          example: one.placeholder ?? null,
          now:
            one.secret || isSecretReference(one.saved)
              ? keptOf(one.saved, one.stored)
              : { kind: "text", value: typeof one.saved === "string" ? one.saved : "" },
        })),
        token: credentials
          ? {
              host: item.auth.accounts?.[0]?.host ?? definition.publicHost,
              command: credentials.loginCommand,
              needs: credentials.tokenAccess,
            }
          : null,
        app: app
          ? {
              name: app.appName,
              host: appHost,
              signedIn: (signIns[appHost] ?? "") !== "",
              overruled: Object.hasOwn(tokens, appHost) && tokens[appHost] !== "",
              installPage: app.installUrl,
              managePage: app.revokeUrl,
            }
          : null,
      },
    ];
  });
}
