import {
  boundIssueTrackerScopes,
  issueTrackerBindingFor,
  issueTrackerBindings,
  issueTrackerBindInput,
  issueTrackerConnectFailure,
  issueTrackerScopeOptions,
  issueTrackerSummary,
} from "@t3tools/client-runtime/state/issue-trackers";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES,
  type IssueTrackerConnection,
  type IssueTrackerConnectionList,
  type IssueTrackerConnectInput,
} from "@t3tools/contracts/issue";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { Asker } from "../../ask.ts";
import { done, errorSentence, failure, notConnected, onlyRead } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { TrackerAccount, TrackerArea, TrackersState } from "./types.ts";

const GONE = "This account is not there any more.";
const idOf = ({ tracker, accountId }: Pick<IssueTrackerConnection, "tracker" | "accountId">) =>
  `${tracker}:${accountId ?? ""}`;
const allOf = (list: IssueTrackerConnectionList) =>
  list.trackers.flatMap((first) => [
    first,
    ...(list.accounts ?? []).filter(({ tracker }) => tracker === first.tracker),
  ]);

function rowOf(
  one: IssueTrackerConnection,
  list: IssueTrackerConnectionList,
  canAdd: boolean,
): TrackerAccount {
  const bindings = issueTrackerBindings(list);
  const projects = Object.entries(bindings).flatMap(([projectId, binding]) => {
    const parts = boundIssueTrackerScopes(one, binding);
    return parts.length === 0 ? [] : [{ projectId: projectId as ProjectId, parts }];
  });
  const isUsed = allOf(list).some(({ tracker, connected }) => tracker === one.tracker && connected);
  return {
    id: idOf(one),
    name: one.displayName,
    workspace: one.workspace ?? null,
    state: !one.connected ? "not connected" : one.account === null ? "rejected" : "connected",
    account: one.account,
    line: issueTrackerSummary(one, bindings),
    keyName: one.credential.label,
    keyPage: one.credential.helpUrl,
    fields: (one.credential.fields ?? []).map(({ key, label, placeholder }) => ({
      key,
      label,
      example: placeholder,
      value: one.fields?.[key] ?? "",
    })),
    partName: one.scopeNoun,
    // One that is bound and no longer offered stays, so that it can be taken away.
    parts: issueTrackerScopeOptions(
      one,
      projects.flatMap(({ parts }) => parts),
    ).map(({ key, name }) => ({ key, name })),
    projects,
    takesAnother: canAdd && one.accountId === undefined && isUsed,
  };
}

export function createTrackers({ atoms, registry, hostLabel }: Asker): TrackerArea {
  return {
    trackers: (environmentId) => {
      const { connections, connect, bindProject } = atoms.issueTrackers;
      const listAtom = connections({ environmentId, input: {} });
      const configAtom = atoms.server.configValueAtom(environmentId);
      const stateAtom = Atom.make((get): TrackersState => {
        const nothing = { loading: false, problem: null, locked: null, accounts: [] };
        const config = get(configAtom);
        if (config === null) return { ...nothing, loading: true };
        const { capabilities } = config.environment;
        if (capabilities.issues !== true)
          return { ...nothing, problem: "T3 on this machine is too old for issue trackers." };
        const answer = get(listAtom);
        const list = AsyncResult.getOrElse(answer, () => null);
        if (list === null)
          return answer._tag === "Failure"
            ? {
                ...nothing,
                problem: errorSentence(
                  squashAtomCommandFailure(answer),
                  hostLabel(environmentId),
                  "The issue trackers could not be read.",
                ),
              }
            : { ...nothing, loading: true };
        return {
          loading: false,
          problem: null,
          locked: get(connect.permissionAtom(environmentId))
            ? null
            : onlyRead(hostLabel(environmentId)),
          accounts: allOf(list).map((one) => rowOf(one, list, list.accounts !== undefined)),
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => state.set(keep(state.get(), next))),
      );
      const find = (id: string) => {
        const list = AsyncResult.getOrElse(registry.get(listAtom), () => null);
        const one = list && allOf(list).find((each) => idOf(each) === id);
        return list && one ? { list, one } : null;
      };
      /** The list was asked again by then. A sentence of the tracker is never lost in a general one. */
      const run = async (
        work: () => Promise<AsyncResult.AsyncResult<unknown, unknown>>,
        fallback: string,
      ): Promise<Result> => {
        const { locked } = registry.get(stateAtom);
        if (locked !== null) return failure(locked);
        const host = hostLabel(environmentId);
        if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
          return failure(notConnected(host));
        const result = await work();
        if (result._tag === "Success") return done;
        if (result._tag !== "Failure" || isAtomCommandInterrupted(result))
          return failure(notConnected(host));
        const error = squashAtomCommandFailure(result);
        return failure(issueTrackerConnectFailure(error) ?? errorSentence(error, host, fallback));
      };
      const send = (input: IssueTrackerConnectInput) =>
        run(
          () =>
            runAtomCommand(
              registry,
              connect,
              { environmentId, input },
              // A failure could repeat what was typed.
              { reportFailure: false, reportDefect: false },
            ),
          "The account could not be connected.",
        );
      return {
        get: state.get,
        subscribe: state.subscribe,
        connect: async (id, { key, fields, another = false }) => {
          const found = find(id);
          if (!found) return failure(GONE);
          const { one } = found;
          if (key.trim() === "") return failure(`Enter the ${one.credential.label}.`);
          const wanted = one.credential.fields ?? [];
          const missing = wanted.find((field) => !fields[field.key]?.trim());
          if (missing) return failure(`Enter the ${missing.label.toLowerCase()} first.`);
          return send({
            tracker: one.tracker,
            token: key.trim(),
            ...(another ? { addAccount: true } : { accountId: one.accountId }),
            ...(wanted.length > 0 && {
              fields: Object.fromEntries(
                wanted.map((field) => [field.key, fields[field.key]!.trim()]),
              ),
            }),
          });
        },
        disconnect: async (id) => {
          const found = find(id);
          if (!found) return failure(GONE);
          const { tracker, accountId } = found.one;
          return send({ tracker, accountId, token: null });
        },
        bind: async (id, projectId, parts) => {
          const found = find(id);
          if (!found) return failure(GONE);
          const { one, list } = found;
          if (parts.length > MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES + 1)
            return failure(`T3 reads at most ${MAX_ISSUE_TRACKER_ADDITIONAL_SCOPES + 1} of them.`);
          const now = boundIssueTrackerScopes(one, issueTrackerBindings(list)[projectId]);
          const input = issueTrackerBindInput(
            projectId,
            one,
            issueTrackerBindingFor(one, now, parts),
          );
          return run(
            () =>
              runAtomCommand(
                registry,
                bindProject,
                { environmentId, input },
                { reportFailure: false },
              ),
            "The project could not be linked.",
          );
        },
        refresh: () => registry.refresh(listAtom),
        close: stop,
      };
    },
  };
}
