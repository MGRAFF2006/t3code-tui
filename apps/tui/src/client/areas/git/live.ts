/** Git through T3, which runs it on the thread's machine, also when that is another one. */
// oxlint-disable effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { VcsActionOperation } from "@t3tools/client-runtime/state/vcs";
import type { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { sanitizeNewRefName } from "@t3tools/shared/git";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { type Asker, ask } from "../../ask.ts";
import { done, errorSentence, failure, notConnected, unexplainedExit } from "../../errors.ts";
import { type Folder, folderOf, NO_FOLDER, type Place } from "../../place.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Failure, Result } from "../../types.ts";
import { gitState } from "./state.ts";
import { filledPage } from "./page.ts";
import type { Git, GitArea, GitDone } from "./types.ts";

const QUIET = { reportFailure: false } as const;
const HOOK_LINES = 500;
const FAILED = "Git could not do this.";
/** What failed, by the step it was in, and the command that says more. */
const PHASES = {
  branch: ["Git could not create the branch."],
  commit: ["Git could not commit.", "git commit"],
  push: ["Git could not push.", "git push"],
  pr: ["The pull request could not be created."],
} as const;
const BUSY = "Something else is running in this repository. Wait until it is finished.";

export function createGit(services: Asker): GitArea {
  const { atoms, registry, hostLabel } = services;
  const { vcs, vcsActions, sourceControl } = atoms;

  return {
    git: (place: Place): Git => {
      const { environmentId } = place;
      const state = createSignal(gitState(null, null, null, false));
      let folder: Folder | null = null;
      let closed = false;
      let stops: Array<() => void> = [];

      const statusAtom = (cwd: string) =>
        vcs.status({ environmentId, input: { cwd, omitWorkingTreeFiles: false } });
      const show = () => {
        if (closed) return;
        if (folder === null)
          return state.set(keep(state.get(), gitState(null, null, NO_FOLDER, false)));
        const result = registry.get(statusAtom(folder.cwd));
        state.set(
          keep(
            state.get(),
            gitState(
              Option.getOrNull(AsyncResult.value(result)),
              registry.get(vcsActions.stateAtom({ environmentId, cwd: folder.cwd })),
              result._tag === "Failure"
                ? errorSentence(
                    Cause.squash(result.cause),
                    hostLabel(environmentId),
                    "The state of this repository could not be read.",
                  )
                : null,
              asked > 0,
            ),
          ),
        );
      };
      let asked = 0;
      const readRemote = async (at: Folder): Promise<Result> => {
        asked += 1;
        const read = await ask(
          services,
          vcs.refreshStatus,
          environmentId,
          { cwd: at.cwd, omitResult: true },
          "The remote could not be asked.",
        );
        asked -= 1;
        show();
        return read.ok ? done : read;
      };
      /** A thread can move into a worktree while its page is open. */
      const follow = () => {
        const next = folderOf(services, place);
        if (next?.cwd === folder?.cwd && stops.length > 0) return;
        for (const stop of stops) stop();
        stops = [];
        folder = next;
        if (next !== null) {
          stops = [
            registry.subscribe(statusAtom(next.cwd), show),
            registry.subscribe(vcsActions.stateAtom({ environmentId, cwd: next.cwd }), show),
          ];
          void readRemote(next);
        }
        show();
      };
      const stopFollowing =
        "threadId" in place
          ? registry.subscribe(atoms.threadShells.threadShellAtom(place), follow)
          : registry.subscribe(atoms.projects.projectAtom(place), follow);
      follow();

      const failed = (
        result: AtomCommandResult<unknown, unknown>,
        fallback: string,
        /** What says more in a shell. */
        shell?: string,
      ): Failure & { readonly shell?: string } => {
        const host = hostLabel(environmentId);
        if (result._tag === "Success" || isAtomCommandInterrupted(result))
          return failure(notConnected(host));
        const error = squashAtomCommandFailure(result);
        const said = errorSentence(error, host, fallback);
        const exit = unexplainedExit(error);
        // The first push of a branch has to say where it goes.
        const whole =
          shell === "git push" && !state.get().tracked ? "git push -u origin HEAD" : shell;
        return exit === null || whole === undefined
          ? failure(said)
          : {
              ...failure(`${said} It stopped with code ${exit}; ${whole} in a shell says why.`),
              shell: whole,
            };
      };
      /** Runs one step, shown as `label` while it does. Only one at a time. */
      const step = async <A>(
        operation: VcsActionOperation,
        label: string,
        work: (at: Folder) => Promise<AtomCommandResult<A, unknown>>,
        fallback = FAILED,
        shell?: string,
      ): Promise<
        { readonly ok: true; readonly value: A } | (Failure & { readonly shell?: string })
      > => {
        const at = folder;
        if (at === null) return failure(NO_FOLDER);
        if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
          return failure(notConnected(hostLabel(environmentId)));
        if (state.get().running !== null) return failure(BUSY);
        const result = await vcsActions.track(
          registry,
          { environmentId, cwd: at.cwd },
          { operation, label },
          () => work(at),
        );
        if (result._tag !== "Success") return failed(result, fallback, shell);
        await readRemote(at);
        return { ok: true, value: result.value };
      };
      /** T3 shows the branch of a thread from the thread itself, so a change of ours has to reach it. */
      const tellThread = async (branch: string | null, expectedBranch?: string | null) => {
        // The thread shows the branch of its own folder only.
        if (!("threadId" in place) || place.repository !== undefined || branch === null)
          return done;
        const told = await runAtomCommand(
          registry,
          atoms.commands.updateMetadata,
          {
            environmentId,
            input: {
              threadId: place.threadId,
              branch,
              ...(expectedBranch === undefined
                ? { worktreePath: folder?.worktree ?? null }
                : { expectedBranch }),
            },
          },
          QUIET,
        );
        return told._tag === "Success"
          ? done
          : failure(`Git is on ${branch} now, but T3 could not note that for this thread.`);
      };

      const run: Git["run"] = async (action, options = {}): Promise<GitDone> => {
        const at = folder;
        if (at === null) return failure(NO_FOLDER);
        if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
          return failure(notConnected(hostLabel(environmentId)));
        const { running, branch } = state.get();
        if (running !== null) return failure(BUSY);
        if (options.files?.length === 0) return failure("Choose at least one file to commit.");
        const message = options.message?.trim();
        let refusedBy: string | null = null;
        let phase: keyof typeof PHASES | null = null;
        const printed: Array<string> = [];
        const result = await runAtomCommand(
          registry,
          vcsActions.runStackedAction({ environmentId, cwd: at.cwd }),
          {
            actionId: crypto.randomUUID(),
            action,
            ...(message ? { commitMessage: message } : {}),
            ...(options.onNewBranch ? { featureBranch: true } : {}),
            // The person decided while looking at this branch.
            ...(branch === null ? {} : { expectedBranch: branch }),
            ...(options.files ? { filePaths: options.files } : {}),
            ...("threadId" in place ? { threadId: place.threadId } : {}),
            projectId: at.projectId,
            onProgress: (event) => {
              if (event.kind === "phase_started") {
                phase = event.phase;
                printed.length = 0;
              }
              if (event.kind === "hook_output" && printed.length < HOOK_LINES)
                printed.push(event.text);
              if (event.kind === "hook_finished" && event.exitCode !== 0)
                refusedBy = event.hookName;
            },
          },
          QUIET,
        );
        if (result._tag !== "Success")
          return isAtomCommandInterrupted(result)
            ? failure("Stopped. Commits made before that stay.")
            : {
                ...(refusedBy === null
                  ? failed(result, ...(phase === null ? ([FAILED] as const) : PHASES[phase]))
                  : failure(`The repository's ${refusedBy} hook refused it.`)),
                ...(printed.length > 0 ? { output: printed.join("\n") } : {}),
              };
        const { branch: made, toast, pr } = result.value;
        if (made.status === "created" && made.name) await tellThread(made.name, branch);
        await readRemote(at);
        return {
          ok: true,
          title: toast.title,
          detail: toast.description ?? null,
          url: toast.cta.kind === "open_pr" ? toast.cta.url : (pr.url ?? null),
        };
      };

      return {
        get: state.get,
        subscribe: state.subscribe,
        run,
        pullRequestPage: async (own) => {
          const { branch, onDefaultBranch, tracked, ahead, pullRequest } = state.get();
          if (own.title.trim() === "") return failure("A pull request needs a title.");
          if (branch === null || onDefaultBranch)
            return failure("Switch to a branch of its own first.");
          if (pullRequest?.state === "open")
            return failure(`#${pullRequest.number} is open for this branch already.`);
          const project = registry.get(
            atoms.projects.projectAtom({
              environmentId,
              projectId: folder?.projectId ?? ("" as never),
            }),
          );
          const status =
            folder && Option.getOrNull(AsyncResult.value(registry.get(statusAtom(folder.cwd))));
          const identity = project?.repositoryIdentity;
          const page = filledPage(
            identity
              ? {
                  web: identity.webUrl ?? `https://${identity.canonicalKey}`,
                  forge: status?.sourceControlProvider?.kind ?? identity.provider ?? "",
                }
              : null,
            branch,
            own,
          );
          if (page === null)
            return failure("The address of this forge's page for it is not known here.");
          if (!tracked || ahead > 0) {
            const pushed = await run("push");
            if (!pushed.ok) return pushed;
          }
          return { ok: true, ...page };
        },
        cancel: () => {
          if (folder !== null)
            registry.get(vcsActions.stateAtom({ environmentId, cwd: folder.cwd })).cancel?.();
        },
        pull: async () => {
          const pulled = await step(
            "pull",
            "Pulling",
            ({ cwd }) =>
              runAtomCommand(registry, vcs.pull, { environmentId, input: { cwd } }, QUIET),
            "Git could not pull.",
            "git pull",
          );
          return pulled.ok
            ? {
                ok: true,
                title:
                  pulled.value.status === "skipped_up_to_date"
                    ? "Already up to date"
                    : `Pulled ${pulled.value.refName}`,
                detail: null,
                url: null,
              }
            : pulled;
        },
        switchTo: async (branch) => {
          const switched = await step(
            "switch_ref",
            `Switching to ${branch}`,
            ({ cwd }) =>
              runAtomCommand(
                registry,
                vcs.switchRef,
                { environmentId, input: { cwd, refName: branch } },
                QUIET,
              ),
            `Git could not switch to ${branch}. It may not exist, or local changes are in the way.`,
          );
          if (!switched.ok) return switched;
          if (folder !== null) void readRemote(folder);
          show();
          return tellThread(switched.value.refName);
        },
        createBranch: async (name) => {
          const refName = sanitizeNewRefName(name);
          if (refName === "") return failure("A branch needs a name.");
          const created = await step(
            "create_ref",
            `Creating ${refName}`,
            ({ cwd }) =>
              runAtomCommand(
                registry,
                vcs.createRef,
                { environmentId, input: { cwd, refName, switchRef: true } },
                QUIET,
              ),
            `Git could not create ${refName}. The name may not be allowed.`,
          );
          if (!created.ok) return created;
          if (folder !== null) void readRemote(folder);
          show();
          return tellThread(created.value.refName);
        },
        init: async () => {
          const made = await step("init", "Creating a repository", ({ cwd }) =>
            runAtomCommand(registry, vcs.init, { environmentId, input: { cwd } }, QUIET),
          );
          return made.ok ? done : made;
        },
        hosts: async () => {
          const found = await ask(
            services,
            atoms.requests.discoverSourceControl,
            environmentId,
            {},
            "The accounts on that machine could not be read.",
          );
          return found.ok
            ? {
                ok: true,
                hosts: found.value.sourceControlProviders.map(
                  ({ kind, label, status, installHint, auth }) => ({
                    id: kind,
                    label,
                    account: Option.getOrNull(auth.account),
                    unavailable:
                      status === "missing"
                        ? installHint
                        : auth.status === "unauthenticated"
                          ? Option.getOrElse(
                              auth.detail,
                              () => `Sign in to ${label} on that machine first.`,
                            )
                          : null,
                  }),
                ),
              }
            : found;
        },
        publish: async ({ host, repository, visibility }) => {
          const published = await step(
            "publish_repository",
            "Publishing",
            ({ cwd }) =>
              runAtomCommand(
                registry,
                sourceControl.publishRepository,
                {
                  environmentId,
                  input: {
                    cwd,
                    provider: host as SourceControlProviderKind,
                    repository: repository.trim(),
                    visibility,
                  },
                },
                QUIET,
              ),
            "The repository could not be published.",
          );
          if (!published.ok) return published;
          const { repository: made, status, branch } = published.value;
          return {
            ok: true,
            title: `Published ${made.nameWithOwner}`,
            detail: status === "pushed" ? `${branch} is there.` : "Commit something to push it.",
            url: made.url,
          };
        },
        refresh: () => (folder === null ? Promise.resolve(failure(NO_FOLDER)) : readRemote(folder)),
        close: () => {
          closed = true;
          stopFollowing();
          for (const stop of stops) stop();
        },
      };
    },
  };
}
