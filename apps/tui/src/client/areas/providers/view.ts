/** One agent in the words of the desktop app. */
import { canManageProviderAccount } from "@t3tools/client-runtime/provider-instance-settings";
import {
  isProviderSignedIn,
  providerAccountStatus,
  providerNames,
  providerSignOutBlocked,
  providerSignOutNote,
} from "@t3tools/client-runtime/provider-sign-in";
import {
  getProviderSummary,
  installedProviderVersion,
  providerStatusTone,
} from "@t3tools/client-runtime/provider-status";
import { providerVersionState } from "@t3tools/client-runtime/provider-update";
import type { ServerProvider } from "@t3tools/contracts/server";
import { mSource } from "gt-i18n";
import type { ProviderInfo } from "./types.ts";

const STATE = {
  success: "ready",
  warning: "attention",
  danger: "broken",
  muted: "quiet",
} as const;

export function providerInfo(provider: ServerProvider, host: string): ProviderInfo {
  const { name, program } = providerNames(provider);
  const { headline, detail } = getProviderSummary(provider);
  const version = providerVersionState(provider, { enabled: provider.enabled, dispatching: false });
  const signedIn = isProviderSignedIn(provider, null);
  const manageable = canManageProviderAccount(provider);
  const blocked = providerSignOutBlocked(provider);
  const note = providerSignOutNote(provider, host);
  return {
    id: provider.instanceId,
    driver: provider.driver,
    name,
    program,
    enabled: provider.enabled,
    state: provider.enabled ? STATE[providerStatusTone(provider, true)] : "off",
    headline,
    detail: detail ?? null,
    email: provider.auth.email ?? null,
    version: installedProviderVersion(provider),
    checkedAt: provider.checkedAt,
    models: provider.models.map((model) => model.name),
    update:
      version.advisory === null
        ? null
        : {
            title: version.advisory.title,
            detail: version.advisory.detail,
            command: version.advisory.updateCommand,
            urgent: version.advisory.emphasis === "strong",
            action: version.run?.label ?? null,
          },
    updating: version.progress,
    updateProblem: version.problem,
    restart: version.restartNotice,
    account: {
      signedIn,
      line:
        blocked === null
          ? providerAccountStatus(provider, null, { discovering: false, environment: host })
          : mSource(blocked),
      known: signedIn || provider.auth.status !== "unknown",
      canSignIn: manageable && provider.enabled && provider.installed,
      canSignOut: manageable && signedIn && blocked === null && provider.auth.canLogout !== false,
      // These words only exist in apps/web.
      signOutQuestion: `This stops running threads that share this sign-in. Thread history is kept.${note === null ? "" : ` ${mSource(note)}`}`,
      help: provider.setup?.documentationUrl ?? null,
    },
    keepsSessions: provider.enabled && provider.nativeSessions?.canList === true,
    canInstall: provider.enabled && !provider.installed && provider.setup?.canInstall === true,
  };
}
