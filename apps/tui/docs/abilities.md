# What people can do in the T3 Code terminal client

**Core** marks the first usable loop. Frequency estimates apply to someone who uses T3 for coding most days. **A** fits the terminal, **B** needs the named handoff, and **C** belongs to another device or OS surface. **Gap** is the remaining integration cost against this checkout: **nothing** means an existing command or opener covers it, **small** means a terminal action or view over existing behavior, and **large** means substantial interaction, persistence, or platform work. The names after each sentence are client-runtime modules, RPCs, or dispatch commands. A dash means the action lives outside those layers.

### 1. Connect and orient
- **Core** Attach to the running local server from any folder and recover when it restarts. — daily · A · `connection/registry`, `connection/supervisor`, `authorization/service` · large
- **Core** Connect to a saved or newly paired remote environment and switch between reachable hosts. — daily · A · `connection/onboarding`, `connection/routes`, `authorization/remote` · small
- **Core** Scan projects and a flat list of threads with age, host, project, and live working, needs-input, done, woken, or failed state. — every hour · A · `orchestration.subscribeShell`, `state/threadList`, `state/threadStatus` · small
- Set up a connection over SSH, the LAN, or T3 Connect and diagnose a failed route. — rarely · A · `connection/diagnosis`, `connection/onboarding`, `server.probe` · large
- Sign in to T3 Connect or a source-control account through its authorization flow. — rarely · B (system browser) · `cloudLink`, `sourceControl.signInStart`, `sourceControl.signInWait` · small

### 2. Start and organize work
- **Core** Start an agent thread in an existing project, a worktree, or a scratch workspace. — every hour · A · `orchestration.launchThread`, `projects.ensureScratch`, `state/newThreadProject` · small
- **Core** Switch to a recent thread and return to the previous one. — every hour · A · `state/threadSelection`, `state/threadOrder` · small
- Find threads by title or content and jump to a matching message. — every hour · A · `orchestration.searchThreads`, `orchestration.searchThreadStream`, `threadMessageJump` · small
- Settle, reopen, snooze, unsnooze, or mark threads unread. — daily · A · `state/threadLifecycle`, `state/threadVisits`, `state/threadTriageOutbox` · small
- Rename, pin, tag, group, reorder, archive, restore, or delete threads individually or in batches. — daily · A · `state/threadCommands`, `state/threadGroups`, `state/archivedThreads` · small
- Open, create, clone, or organize projects and their tracked repositories. — weekly · A · `projects.mutate`, `projects.createNew`, `projectClone.start`, `state/projectTrackedFolders` · small

### 3. Read and navigate a conversation
- **Core** Read a thread while text and work stream in, with consecutive tool calls folded and expandable with their timings. — every hour · A · `orchestration.subscribeThread`, `state/threads`, `work-log/threadFeed`, `work-log/runFolds` · large
- Scroll back through older turns, find text in a thread, and open deferred work details. — every hour · A · `state/threadHistoryController`, `state/threadHistoryHttp`, `orchestration.getTurnItem` · large
- Copy or quote a reply, cite a message, or open a thread reference. — daily · A · `threadReference`, `promptLinks`, `state/threadLinks` · small
- Open a side chat, inspect a subagent, and return to the parent thread. — daily · A · `sideThread`, `state/threadSubagents`, `orchestration.getThreadFamily` · small
- Inspect thread details such as origin, workspace, context use, and linked work. — daily · A · `state/threadDetail`, `state/contextWindow`, `state/threadRelationships` · small
- View a rendered HTML reply, PDF, image, video, or interactive MCP app. — weekly · B (browser or system viewer) · `htmlRenderCitation`, `filePreview`, `mediaActions`, `mcpApps.readResource` · small

### 4. Write and send
- **Core** Edit a multiline draft, switch away and return to it, and send it once even if the reply to the send is lost. — every hour · A · `state/savedDrafts`, `state/threadOutbox`, `message.dispatch` · large
- Attach files or screenshots, add workspace references, or paste a long excerpt as context. — daily · A · `state/attachmentUploads`, `state/composerPathSearch`, `attachments.createUploadUrl` · small
- Recall, stash, or revise prompts and use suggestions, skills, or provider commands. — daily · A · `state/savedDrafts`, `state/threadUndo`, `orchestration.subscribePromptSuggestion`, `providerSkills` · small
- Dictate a prompt or listen to a reply while away from the screen. — weekly · B (OS audio or phone) · `voice-input`, `readAloud`, `speech` · large

### 5. Control agent work
- **Core** Pick a provider, model, effort, and supported options or execution modes for the thread. — every hour · A · `state/models`, `modelOptionMemory`, `thread.model-selection.set`, `thread.runtime-mode.set`, `thread.interaction-mode.set` · small
- **Core** Steer the active run with new instructions and see what delivery mode was chosen. — every hour · A · `state/composerDispatch`, `state/threadExecution`, `message.dispatch` · small
- **Core** Queue a follow-up and edit, reorder, promote, start, or cancel it before it runs. — every hour · A · `state/threadCommandQueue`, `queuedRunEdit`, `orchestration.dispatchCommand` · small
- **Core** Interrupt active work and decide when queued work can resume. — every hour · A · `run.interrupt`, `queue.resume`, `orchestration.forceStopThread` · small
- **Core** Find pending questions and approvals and answer or deny them in the right thread. — every hour · A · `state/threadRequests`, `state/pendingUserInput`, `runtime-request.respond` · small
- Review a plan, manage a supported provider goal, or resume a failed or rate-limited run. — daily · A · `state/threadExecution`, `state/resumeThread`, `message.dispatch` · small
- Respond to a secret, feedback, or environment-link request. — weekly · A · `secrets.answerRequest`, `agentFeedback.answerRequest`, `peerLinks.answerRequest` · small

### 6. Work with files and shells
- Open or reattach to a shell in the thread workspace and switch between sessions. — daily · A · `terminal.open`, `terminal.attach`, `terminal.write`, `state/terminalSession` · large
- Browse, search, or open project files and jump from a reference to an editor. — daily · A · `projects.listEntries`, `projects.searchContents`, `projects.readFile`, `shell.openInEditor` · small
- Run a project script or inspect and cancel worktree setup. — daily · A · `terminal.open`, `subscribeWorktreeSetup`, `worktreeSetup.cancel` · small
- Switch branches or create, move, or remove a workspace or worktree. — weekly · A · `state/vcs`, `vcs.createWorktree`, `threads.moveWorkspace`, `vcs.removeWorktree` · small

### 7. Inspect and ship changes
- Review a turn, working tree, or branch diff and navigate between changed files. — daily · A · `state/checkpointDiff`, `orchestration.getTurnDiff`, `orchestration.getFullThreadDiff`, `review.getDiffPreview` · large
- Rewind a conversation and choose whether to restore files to its checkpoint. — weekly · A · `state/threadUndo`, `state/threadCheckpoints`, `checkpoint.rollback` · small
- Commit, pull, push, publish, or prepare a pull request from the current work. — daily · A · `git.runStackedAction`, `vcs.pull`, `sourceControl.publishRepository`, `git.preparePullRequestThread` · small
- Browse pull requests, stacks, checks, and artifacts, then link a PR to a thread and watch it. — daily · A · `state/pullRequests`, `threadPullRequests`, `pullRequests.checks`, `pullRequests.stack` · small
- Review a PR, comment on lines, submit a verdict, or merge it. — weekly · A · `pullRequests.diffFileContents`, `pullRequests.submitReview`, `pullRequests.runAction` · large
- Find, link, triage, or update an issue and start agent work from it. — weekly · A · `state/issues`, `issues.update`, `server.prepareTriage`, `thread.issue.link` · small

### 8. Preview and capture
- Open a preview URL or forwarded development port in a real browser. — daily · B (system browser) · `state/previewTunnel`, `preview.open` · small
- Share preview tabs and use element selection, annotations, recordings, profiles, or device viewports. — weekly · B (T3 browser view) · `state/preview`, `preview.list`, `preview.adjust` · small
- See or drive an attached simulator or device, and bring what happened back into a thread. — weekly · B (T3 device view) · `device.list`, `device.open`, `device.action` · small
- Capture a local OS window and its accessibility text through SnapShot. — rarely · B (desktop capture) · — · nothing

### 9. Automate, delegate, and share
- Create or edit scheduled and webhook tasks, trigger them, and see their runs. — weekly · A · `scheduledTasks.upsert`, `scheduledTasks.subscribe`, `scheduledTasks.runNow`, `scheduledTasks.listWebhookDeliveries` · small
- Start a durable workflow, answer its questions, or resume and cancel it. — weekly · A · `workflows.subscribe`, `workflows.answer`, `workflows.resume`, `workflows.cancel` · small
- Give a teammate a guest link, accept guest input, or close access again. — weekly · A · `state/guestShare`, `guestShare.create`, `thread.guest-share.close`, `message.dispatch` · small
- Link environments, read a linked thread, or hand a thread off to another machine. — weekly · A · `peerLinks.subscribeThread`, `peerLinks.link`, `threadHandoff.start`, `handoff` · large
- Import a supported provider session or let an outside agent work through T3. — rarely · A · `agentSessions.scan`, `agentSessions.import`, `state/connectMcpApproval` · small

### 10. Configure agents and projects
- Install or update a provider, choose the executable and account, and configure model defaults. — weekly · A · `provider.install.start`, `providerSignIn`, `providerInstanceSettings`, `server.updateProvider` · small
- Set project defaults for permissions, branches, worktrees, scripts, and tracked folders. — weekly · A · `state/projectCommands`, `state/projectTrackedFolders`, `server.updateSettings` · small
- Enable tools and MCP servers, manage their sign-in, and choose how secrets are supplied. — weekly · A · `toolsSettings`, `mcpGateway.servers`, `mcpGateway.signInStart`, `server.checkSecretSource` · small
- Set terminal appearance, key bindings, focus behavior, and tool-call density. — rarely · A · `keybindingWhen`, `toolsSettings` · small
- Manage pairing grants and sessions, approve devices, or revoke access. — rarely · A · `accessSettings`, `accessMatrix`, `subscribeAuthAccess` · small

### 11. Check usage and maintain hosts
- See model limits, tokens, cost, and recent usage. — weekly · A · `state/usage`, `usageSources`, `server.getUsageSummary` · small
- Explain connection failures, slow operations, or high CPU, memory, or disk use. — rarely · A · `connection/diagnosis`, `server.getTraceDiagnostics`, `server.getHostResources`, `server.getDatabaseStorage` · small
- Start, update, restart, or remove a host service and reclaim database space. — rarely · A · `server.updateServerWithProgress`, `server.reclaimDatabaseSpace` · nothing
- Configure host exposure, launch a host triage session, or validate managed policy. — rarely · A · `server.prepareTriage` · nothing

### 12. Use other client surfaces
- Get work and approval alerts while away from the terminal. — daily · B (mobile or desktop notifications) · `state/threadActivityAnnouncement`, `state/threadAlertKinds` · nothing
- Put an agent-maintained widget on the phone home screen. — rarely · C (the phone launcher owns placement) · `homeWidgetsSubscribe`, `homeWidgets.applyEdits` · nothing
- Make T3 the OS default browser or load a dev frontend into an Electron window. — rarely · C (OS association and Electron window ownership) · — · nothing

## Another way here

- **Unlock an Office or OpenDocument attachment with its password.** T3's server never sees that password: the web client decrypts
  the file in the browser, only to draw it as a page. This client shows the text of such documents and does not decrypt a locked
  one. `m` → Save the file, then the program for it on this computer asks for the
  password. `b` opens the thread in the web client, which can show it unlocked.

## Built, but not proven

These are in the client and work with made-up data. Nobody has seen them do the real thing yet:

- **A review guide written by a real model.** On GitHub a stand-in for Codex wrote one: asking for it, reading by it, its excerpts,
  notes and questions, and a push after it all work. What a real model writes, and how long it takes, nobody has seen.
- **A stack on TanStack Source, and artifacts.** A real stack on GitHub was merged on 2026-12-30: the question named both layers.
  TanStack Source takes those below along with a plain merge. That was only tried with a server told to behave like it, against the
  made-up GitHub. Artifacts need a newer server than the one that was tried.
- **Signing in to an MCP server.** Adding, editing with a kept secret, turning off and removing one are proven, and so is a server
  that wants no sign-in. None that wants one was there to try.
- **A secret out of 1Password.** Adding, changing and removing a source is proven, and that a wrong reference and a store nobody
  can open say so. No real store was there to read from. T3 itself hides this still: a machine has it only with
  `T3CODE_FEATURE_FLAGS=secret_providers`.
- **Signing in a second account.** Adding another Claude, Codex or ChatGPT, its settings, variables, keys and models, and removing it
  are proven. Nobody has signed one in on a test server.
- **An outside agent that asks for access.** Its own sign-in opens T3's page `/connect-agent` in the browser, and the yes is given
  there: only that address carries what it asks for, so this client cannot open the page by itself. Here one copies the address
  for the agent, sees such clients and takes their access away.
- **Text generators and sources of usage limits.** Adding, testing, keys, switching and removing run against a stand-in on a
  test server. Nobody has tried them with a real key of OpenAI, OpenRouter or Anthropic, or with a real CLIProxyAPI hub.
- **The usual price of a model beside one's own.** T3 does not say what it would count with, so the page only offers the way back.
- **Speech by a service in the cloud.** On the machine itself all of it is proven: downloading a model with its progress, reading
  aloud, turning that sound into text again, the shared words. No service was asked with a real key.
- **As whom T3 acts for a repository, on the real GitHub.** T3 says it itself, and every case but a variable of the server is proven
  against a stand-in. For GitLab and the others T3 cannot say it, and the page says so.
- **Signing in to forges and issue trackers.** Accounts, exceptions, tokens, T3's app for GitHub, and Linear with two accounts run
  against stand-ins on a test server. Nobody has tried them with a real account. Jira is only proven up to its form.
- **What a machine tells phones** (pushes and Live Activities). No machine linked with T3 Connect was there to show the row with
  real data. This client cannot switch it: T3 Connect signs in only T3's own apps. The way out is there, or the command that the
  row copies, `t3 connect publish` on that machine.
- **An agent out of the ACP registry.** The search is proven against the real registry. Nobody has added one from there: that
  downloads a program of somebody else. An agent by its command, its own sessions and being off for one project are proven with
  T3's own stand-in for such an agent. It cannot delete a session, so that is only made up.
- **Tools that never ask again.** The list and taking one back are built; nobody has answered "always" on a test server yet.
- **Own words that dismiss a question which takes only its own answers.** Covered by tests only: in T3 only the Antigravity
  adapter asks questions that refuse own words. With Claude and Codex own words become the answer, which is proven.
- **Pull requests, the part one account alone cannot show.** Creating, reading, commenting, conflicts and merging were tried
  against the real GitHub on 2026-12-30. Open are a review by a second person with approval or a request for
  changes, asking a reviewer, merging by itself once everything passed, and a pull request from a fork.
- **Watching a pull request, when somebody says something.** A check that failed made the agent go on. A comment by the own account
  did not within 90 seconds, and no other account was there.
- **A pull request in one's own words, the last step.** The address with title and text is right, but nobody has pressed the button on
  GitHub's page behind it.

## What is missing

The only list of it. Whoever finds something missing writes it here, and takes it out with the commit that brings it. `[data]` waits
for a call of the client, `[page]` has the call and no page.

- `[page]` Dictating a message, reading an answer aloud, and what both use on which machine: `voice`, `transcribe`, `speak`. Without a
  call yet: signing in to OpenRouter instead of a key, T3's cleaning of a dictated text, and text while somebody still speaks.
- `[page]` Of the newest T3: how many choices a question takes (`least`, `most`, `mayBeNone`), a question a finished agent left open
  (`leftQuestion`), a queued message that started while it was edited, and "Use template" (`templates` of a message). The open question
  is not proven with two real machines: only an agent of a real provider leaves one.
- `[data]` What is wrong in T3's own `keybindings.json`.

## Limits of pull requests

- T3 gives the log of a check only to agents. Here `b` on a check goes to its page, with GitHub Actions to exactly that job, and
  “Ask an agent about it” hands the address over.
- T3 has no way to create one as a draft or into another base. It can be made a draft right after, and the page of the forge, which
  opens for one in your own words, has both.
- The order of the list, newest or oldest first, is of what is loaded. Forges only know the last change.
- What others write or push shows on an open page after two minutes at most, because the server remembers the answers of the forge
  for up to a minute. `^R` asks at once.
- After a merge or close the forge may keep the branch. When it is gone, a closed pull request cannot be opened again; GitHub gives no
  reason for that, so ours only names the likely one.
- With old and new side by side, a comment on a removed line that stands beside an added one may not be drawn. It is counted and sent.

## What to build after the core loop

1. **Everyday retrieval and triage.** Add search, older history, jump and copy, status actions, and the archive first. They shorten almost every return to an existing thread. Start with shared queries and commands, then add pagination with a stable scroll anchor.
2. **Everyday workspace and recovery.** Add files and context, prompt recall, side chats and run recovery, then host shells and text diffs. Most actions already have contracts. Reserve time for PTY input, resize and reattach, uploads, and large diff rendering.
3. **Review and handoffs.** Start with PR and issue lookup, checks, and a single opener for existing browser, media, device, and graphical views. These give immediate value without building another viewer. Add native review comments, edits, and publishing where the text workflow earns the cost.
4. **Weekly coordination.** Add schedules, workflows, guest access, peer links and portable handoff, provider and project configuration, and usage. They have shared APIs, with more permission and lifecycle states to handle than the daily actions.
5. **Occasional host and platform work.** Expose SSH setup, access administration and diagnostics as needed, and reuse `t3 up`, `t3 service`, `t3 update`, `t3 doctor`, `t3 trace`, `t3 triage`, and `t3 policy`. Keep OS-specific actions in the client or OS that owns them.

## Ten client-runtime facts for a non-React client

1. **Read atoms with a registry.** Make one `AtomRegistry` for the app, share it with the Effect atom runtime, use `get` for the current snapshot and `subscribe` or `mount` for live state, and release subscriptions when their consumers leave. Render `AsyncResult` loading, success and failure explicitly. [Web registry](../../web/src/rpc/atomRegistry.ts) · [Runtime](../../../packages/client-runtime/src/state/runtime.ts)
2. **You can consume Effect streams directly.** `EnvironmentShells` and `EnvironmentThreads.changes(ref)` provide projections. The latter is what the shared thread atom wraps. Use scoped fibers and environment-scoped IDs. [Shells](../../../packages/client-runtime/src/state/environmentShells.ts) · [Thread service](../../../packages/client-runtime/src/state/environmentThreads.ts) · [Thread atoms](../../../packages/client-runtime/src/state/threads.ts)
3. **React is in the hosts.** Reuse the runtime layer, atoms and services without a React provider. Web hooks own view, DOM focus and send integration, and mobile supplies its own registry and platform services. The terminal must supply its storage, credential, network, focus and rendering adapters. [Client state layer](../../../packages/client-runtime/src/state/clientState.ts) · [Web send hook](../../web/src/components/chat/useComposerSend.ts) · [Mobile registry](../../mobile/src/state/atom-registry.ts) · [Persistence interfaces](../../../packages/client-runtime/src/platform/persistence.ts)
4. **The supervisor owns reconnects.** Keep one registration per environment and let durable subscriptions follow replacement sessions. Socket health, config readiness, shell freshness and thread freshness are different signals. Mutations never replay just because the socket reconnects. [Supervisor](../../../packages/client-runtime/src/connection/supervisor.ts) · [Environment streams](../../../packages/client-runtime/src/state/environmentStreams.ts) · [Connection guide](../../../docs/internals/09_connection-runtime.md)
5. **A detail subscription makes the client a viewer.** `orchestration.subscribeThread` claims a server viewer for its lifetime and can keep provider state loaded. Multiple local consumers share a scoped thread stream, released by its last reader. For an unopened thread, fetch a bounded HTTP snapshot or call `saveLatestPage`. [Thread service](../../../packages/client-runtime/src/state/environmentThreads.ts) · [Socket handler](../../server/src/ws.ts) · [Server viewers](../../server/src/orchestration-v2/ThreadViewers.ts)
6. **Being seen is a separate write.** Run `ThreadVisits.track(ref)` or mount the visit atom for the thread the person is reading. Supply `ThreadViewing` or a visibility atom to prevent background visits. The tracker sends a `thread.visit` watermark and throttles updates during streaming. [Visits](../../../packages/client-runtime/src/state/threadVisits.ts)
7. **Cache projections and replay cursors together.** Persist shell and bounded thread pages by environment, with sequence and `eventLogId`, and display cached data as stale until confirmed. The short-lived in-memory resume cache survives the live reader. A partial shell omits some idle children and older settled threads, so absence alone proves nothing about deletion. Explicit environment removal clears its stored data. [Persistence](../../../packages/client-runtime/src/platform/persistence.ts) · [Cache encoding](../../../packages/client-runtime/src/platform/orchestrationCache.ts) · [Shell reducer](../../../packages/client-runtime/src/state/shellReducer.ts) · [Connection guide](../../../docs/internals/09_connection-runtime.md)
8. **Permissions are reactive and checked again by the server.** Use the command's `permissionAtom` against current environment access and the actual payload, then execute through `createEnvironmentRpcCommand` or the matching shared command. A client grant and a provider approval or runtime mode govern different actions. [Command permissions](../../../packages/client-runtime/src/state/commandPermissions.ts) · [RPC scope map](../../../packages/contracts/src/clientRpcPermissions.ts)
9. **Give each send durable identity.** Persist the draft/outbox and stable `commandId` and `messageId` before dispatch if offering send recovery. Reconcile ambiguous outcomes using the same identity and payload, and treat a new deliberate send as a new command. Shared outbox logic helps classify delivery, but storage and delivery orchestration belong to the client. The pending local outbox and the server's queued runs are separate. [Outbox logic](../../../packages/client-runtime/src/state/threadOutbox.ts) · [Mobile delivery](../../mobile/src/state/threadOutboxDelivery.ts) · [Server receipts](../../server/src/orchestration-v2/EventSink.ts)
10. **Long threads open on a bounded window.** Provide `ThreadHistoryController` to page older entries and expand deferred work via HTTP. Hold the scroll anchor during merges, expose loading and boundary state, and opt into detached history gaps only if the timeline can draw and fill them. [History controller](../../../packages/client-runtime/src/state/threadHistoryController.ts) · [History HTTP](../../../packages/client-runtime/src/state/threadHistoryHttp.ts) · [Work-log anchoring](../../../packages/client-runtime/src/work-log/scrollAnchor.ts)

## Sign in locally without a pasted link

- **Discover the intended host before issuing anything.** Use the selected T3 home and its `userdata` or `dev` state directory. `server-runtime.json` supplies the PID and origin. `readLiveServerRuntimeState` checks PID liveness, and `t3 pair` also probes the environment descriptor and checks protocol before it opens the auth layer. Use the host's matching CLI and re-discover the origin on restart. Match the descriptor's environment ID to the intended host before sending credentials, especially if a PID or port was reused. [Runtime state](../../server/src/serverRuntimeState.ts) · [State paths](../../server/src/config.ts) · [Pair discovery](../../server/src/cli/pair.ts)
- **Use a scoped bearer for RPC.** The current `t3 auth session issue` accepts `--base-dir`, `--ttl`, repeatable `--scope`, and `--json` or `--token-only`. Run the matching host CLI as the account that owns the T3 home, capture the result privately, and use the token for authenticated HTTP and the WebSocket upgrade. `t3 usage` is the direct bearer WebSocket example. A transport without upgrade headers can use the RPC WebSocket ticket exchange. `RunningServer.serverClient` shows scoped mint-and-revoke with a two-minute TTL for HTTP. `withThreadTools` uses that same host authority for `/mcp`, but mints an MCP-audience session with a full-access ceiling and revokes it on scope exit. RPC authentication rejects that MCP audience. Its configured expiry is 30 days if the command dies before cleanup. [Auth CLI](../../server/src/cli/auth.ts) · [Usage CLI](../../server/src/cli/usage.ts) · [Running-server helper](../../server/src/cli/runningServer.ts) · [Thread CLI](../../server/src/cli/thread.ts) · [Authorization](../../server/src/auth/EnvironmentAuth.ts) · [Ticket exchange](../../../packages/client-runtime/src/authorization/remote.ts)
- **The trust comes from access to the host's auth state.** The CLI opens the local auth database to issue credentials. Loopback and a forwarded port still require authentication, and a same-machine account without access to the T3 home must pair or use an authorized credential. Ask for the scopes the client needs. The default CLI scopes are broad and the default bearer TTL is 30 days. Keep bearer tokens out of arguments, logs, URLs and shell history. Redact upgrade URLs that carry short-lived WebSocket tickets. Use a short explicit TTL and revoke where practical. The desktop's private launch bootstrap passes a secret to its own backend, generates a current bootstrap grant and exchanges it for a session. An unrelated terminal client uses the owner-side CLI or ordinary pairing. [Scopes](../../../packages/contracts/src/auth.ts) · [Session TTL](../../server/src/auth/SessionStore.ts) · [Desktop launch](../../desktop/src/backend/DesktopBackendManager.ts) · [Desktop bearer bootstrap](../../desktop/src/backend/DesktopLocalEnvironmentAuth.ts)
- **Over SSH, the server owner is on the far end.** Run the terminal client there for the same local flow, or keep the UI here and forward a local loopback port to the remote server's loopback listener. Discover and mint on the remote side with the matching CLI as the remote T3 owner. Desktop-managed SSH is the existing precedent: it starts or adopts the remote server, runs `auth pairing create --base-dir … --json` remotely, and exchanges the one-time grant over the forward. This also gives a no-paste flow. Plain `t3 pair` prints a one-time URL and QR code for manual pairing. SSH authenticates the host login and protects the transport. Credential issuance still follows the remote account's filesystem permissions. [SSH runtime discovery](../../server/src/cli/sshHelper.ts) · [SSH tunnel](../../../packages/ssh/src/tunnel.ts) · [Desktop SSH exchange](../../desktop/src/ipc/methods/sshEnvironment.ts) · [Remote access guide](../../../docs/user/remote-access.md#desktop-managed-ssh) · [Pair CLI](../../server/src/cli/pair.ts)

## Which servers work

- **Require orchestration protocol 2.** Read `/.well-known/t3/environment` and compare `orchestrationProtocolVersion` to `ORCHESTRATION_PROTOCOL_VERSION`. An absent version is treated as 1. The checked-out package is 0.1.18. Local release tags show protocol 2 in October 2026 nightlies and every stable release from v0.1.0 through v0.1.18. Use the advertised protocol to decide connectivity. Use the installed server's descriptor and capabilities to decide which actions it can actually perform. The stable version range is source evidence, with no cross-version clients run for this guide. [Protocol and descriptor](../../../packages/contracts/src/environment.ts) · [Server package](../../server/package.json) · [Client compatibility](../../../packages/client-runtime/src/connection/compatibility.ts)
- **Negotiate optional features.** Use `/ws?orchestrationProtocol=2` and `x-t3-orchestration-protocol: 2` on HTTP endpoints whose schemas require it. Advertise the wire shapes the client understands through `clientCapabilities` (`settingsSecretReferences`, `httpUsageLimitSources` for the shared runtime). Independently gate server features by descriptor/config flags, such as `freshContext`, `shellThreadFamilies`, `serverSelfUpdate`, and `oneTimeSchedules`. Thread stream optimizations have their own `accept*` request fields. [HTTP contract](../../../packages/contracts/src/environmentHttp.ts) · [Thread stream contract](../../../packages/contracts/src/orchestrationV2.ts) · [Socket negotiation](../../server/src/ws.ts)
- **Stop retrying on a mismatch.** Current servers reject an absent or different WebSocket version at upgrade with HTTP 426 and `orchestration_protocol_incompatible`. The client marks that environment blocked as unsupported and explains which side to update. For an older server it can offer a host update when advertised. `t3 pair` refuses to mint for a different protocol and prints a command using the detected server version. [Socket upgrade](../../server/src/ws.ts) · [Client compatibility](../../../packages/client-runtime/src/connection/compatibility.ts) · [Pair compatibility](../../server/src/cli/pair.ts)

The inventory was checked against the [user guides](../../../docs/user/README.md), [web routes](../../web/src/routes), [command palette](../../web/src/components/CommandPaletteContent.tsx), [keybindings](../../../packages/contracts/src/keybindings.ts), [desktop menu](../../desktop/src/window/DesktopApplicationMenu.ts), [mobile features](../../mobile/src/features), [Nitro navigation](../../mobile-nitro/src/navigation/detailScreens.tsx), [host CLI](../../../docs/user/cli.md), and [RPC contract](../../../packages/contracts/src/rpc.ts). The [look-back](look-back.md) and [old audit and comments](https://github.com/MGRAFF2006/t3code-tui/issues/1) supplied historical context.
