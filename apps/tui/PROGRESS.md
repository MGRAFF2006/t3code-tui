# Terminal client progress

Upstream: `d16198f5c8596a7c0a21aef3d9ff51611d139435` (the fetched [origin/main snapshot](https://github.com/pingdotgg/t3code/tree/d16198f5c8596a7c0a21aef3d9ff51611d139435))

The goal is full ability parity with web, desktop and mobile, in the [terminal's own interaction design](docs/design.md).

**Done** means a person used the complete action in the running app, it passed the [look-back checklist](docs/look-back.md#checklist-from-mathiss-corrections) and the design owner's review, and it worked at **60x15, 80x24, 120x40 and 200x50** and in terminals without newer protocols, using its fallback. Exercise the way out and any handoff as part of the action. Half-finished work stays open or in work. Only the lead sets **done**.

States are **open**, **in work**, **done** and **not possible**. A **not possible** decision must name the technical constraint and give the person a working route to finish the action. Everything starts **open**, including native OS actions whose proposed terminal form is a handoff. **W** is web, **D** desktop, **M** mobile (shipping or Nitro). A surface listed on a row has an entry point for the action, with host, OS, provider and feature-flag limits where applicable. Frequency estimates describe a regular coding day.

The source anchors under each slice identify upstream actions and shared implementation. The [ability inventory](docs/abilities.md) and [old audit](https://github.com/MGRAFF2006/t3code-tui/issues/1) are useful for cross-checking. Run [upstream-news](scripts/upstream-news) after fetching to see changes to assess against this page.

## 1. First milestone · core loop

Needs no earlier slice. Runtime: `connection/registry`, `connection/supervisor`, `authorization/service`, `state/environmentShells`, `state/threadList`, `state/threadVisits`, `state/threads`, `state/threadHistoryController`, `state/threadOutbox`, `state/composerDispatch`, `state/threadRequests`, `state/models`, `work-log/threadFeed`. RPC: `subscribeServerConfig`, `orchestration.subscribeShell`, `orchestration.subscribeThread`, `orchestration.launchThread`, `orchestration.dispatchCommand`, `orchestration.forceStopThread`. Sources: [local bootstrap](../desktop/src/backend/DesktopLocalEnvironmentAuth.ts), [thread shortcuts](../web/src/components/chat/useChatShortcuts.ts), [approval and question payloads](../../packages/contracts/src/orchestrationV2.ts), [terminal host sign-in example](../server/src/cli/usage.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| core.connect | Open T3 from any folder, attach to the local server and reconnect after its restart. | D | day | Launch command and status rule | open |
| core.pair | Connect to a server using its address and pairing link or code, then reopen that connection later. | W D M | day | Ctrl+K Connect sheet | open |
| core.offline | Read saved work and keep drafting while the host is offline. | W D M | day | Cached conversation, box and Offline status rule | open |
| core.scan | Scan a flat list of threads with their project, age and live state. | W D M | hour | Thread list and symbols | open |
| core.switch | Move between threads and return to the last one. | W D M | hour | List Enter and Ctrl+K Enter | open |
| core.navigate | Go backward or forward through visited views or jump to a numbered thread. | W D M | day | Ctrl+K navigation actions and number hints | open |
| core.attention | Go to the next thread waiting for you or with news since you left. | W D M | hour | Ctrl+G and need-you count | open |
| core.read | Open at unread work, read replies as they stream, and keep your place while reading above the live end. | W D M | hour | Conversation, paging keys and New since you left line | open |
| core.history | Load older turns and move to earlier prompts or back to the latest reply. | W D M | hour | PgUp, n/p and g/G | open |
| core.worklog | Fold and expand tool calls and thinking, and read their output, failures, timestamps and duration. | W D M | hour | Conversation lines, Enter and a | open |
| core.copy | Copy selected conversation text or the source of a message or tool result. | W D M | hour | c or selection, OSC 52 with terminal copy fallback | open |
| core.focus | Move focus between the list, conversation, box and sheets without losing the draft. | W D M | hour | Esc, Enter and Tab | open |
| core.draft | Write and edit a multiline prompt and recover the draft after leaving the thread or restarting the app. | W D M | hour | Box, Ctrl+J and editing keys | open |
| core.format | Format a prompt as Markdown, paste plain text, or undo and redo a text edit. | W D M | day | Box, editing keys and formatting commands | open |
| core.template-card | See a template Codex saved by its name and kind, and begin a message that uses it. | W D | week | Name in the reply, Use template in its Actions | open |
| core.start | Start a thread in the current project with its inherited options. | W D M | hour | Ctrl+N, box and Enter | open |
| core.send | Send a message and recover an uncertain or offline send without sending it twice. | W D M | hour | Enter, sending or not-sent line and retry | open |
| core.steer | Steer a run in progress and see when the provider needs another delivery mode. | W D M | hour | Ctrl+S or Enter according to the default | open |
| core.queue | Queue a follow-up behind active work and see it waiting. | W D M | hour | Enter or Ctrl+S and queued conversation line | open |
| core.stop | Interrupt the active turn and see whether the queue is held. | W D M | hour | Ctrl+C twice with the named target | open |
| core.approve | Approve or deny a pending request and choose an available persistent approval. | W D M | hour | Approval sheet and y/a/n/p | open |
| core.answer | Answer pending questions with single or multiple choices or your own words. | W D M | hour | Number keys and Tab to custom answer | open |
| core.answer-limits | See how many choices a question needs or allows, and send only a number that fits. | W D M | week | Question sheet, the number beside the question | open |
| core.dismiss | Dismiss a question without sending an answer. | W D | day | Question sheet and Dismiss command | open |
| core.model | Choose a provider, model and model-specific options such as reasoning effort. | W D M | hour | Ctrl+O filtered sheet | open |
| core.mode | Choose the permission and interaction mode supported by the selected provider. | W D M | day | Ctrl+O sheet | open |
| core.settle | Settle, reopen, snooze or wake a thread, and undo the last triage action. | W D M | day | s/z, Ctrl+Z and Ctrl+K | open |
| core.quit | Leave the client with drafts saved while agents continue running. | W D M | day | Ctrl+Q | open |

## 2. Diffs

Needs **1**. Runtime: `state/checkpointDiff`, `state/review`, `diffFileOrder`, `whitespaceChanges`, `pullRequestReviewDrafts`. RPC: `orchestration.getTurnDiff`, `orchestration.getFullThreadDiff`, `review.getDiffPreview`, `review.getBranchCommits`, `review.getDiffFileContents`. Sources: [diff guide](../../docs/user/diffs.md), [web diff panel](../web/src/components/DiffPanel.tsx), [Nitro diff settings](../mobile-nitro/src/features/settings/DiffsScreen.tsx).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| diff.turn | Open the file changes from a specific turn or the whole thread. | W D M | day | Changed-files line, Enter and Ctrl+D | open |
| diff.compare | Compare working changes or a branch against a chosen base. | W D M | day | Ctrl+D then comparison sheet | open |
| diff.repository | Switch the diff to a different repository in a multi-repository workspace. | W D M | day | Diff source sheet | open |
| diff.commits | Browse the branch's commits and inspect one commit's changes. | W D M | week | Commits sheet and Enter | open |
| diff.navigate | Jump between changed files or hunks and expand omitted context. | W D M | day | n/p, Enter and context lines | open |
| diff.find | Find text in a diff and move among its matches. | W D | day | Ctrl+F within diff | open |
| diff.comment | Attach a comment to changed lines and send the review context to the agent. | W D M | day | i comment sheet and box | open |
| diff.copy | Copy a changed line, path or selected patch for use elsewhere. | W D M | day | c and Ctrl+K Copy patch/path | open |
| diff.presentation | Choose stacked or split diffs, collapsed files, whitespace filtering and change colours. | W D M | week | Diff settings sheet with stacked fallback | open |

## 3. Files

Needs **1**. Runtime: `state/filesystem`, `state/fileMetadata`, `state/workspace`, `filePreview`, `zip/boundedZip`. RPC: `projects.listEntries`, `projects.listIgnoredFiles`, `projects.readFile`, `projects.writeFile`, `filesystem.getMetadata`, `assets.createUrl`, `shell.openInEditor`. Sources: [workspace files in the diff guide](../../docs/user/diffs.md#workspace-files), [mobile file views](../mobile/src/features/files), [Nitro file views](../mobile-nitro/src/features/files), [desktop file IPC](../desktop/src/ipc/methods).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| file.tree | Browse the workspace tree and reveal ignored files when needed. | W D M | day | Ctrl+K Files sheet and Enter | open |
| file.read | Follow a file citation to a text file and jump to the cited line. | W D M | day | Conversation reference and Enter | open |
| file.edit | Edit a workspace text file and save it back to the host. | W D | day | Ctrl+K Edit file and configured editor | open |
| file.conflict | Recover both versions when an agent changes a file while you are editing it. | W D | week | Conflict sheet with diff and keep choice | open |
| file.comment | Comment on lines in a workspace file and attach the comment to the prompt. | W D M | day | i in file view and context line | open |
| file.copy | Copy a file's contents, relative or absolute path, or a reference to a line. | W D M | day | c or Copy sheet | open |
| file.editor | Open a workspace path in your chosen external editor and set the default destination for file links. | W D | day | Ctrl+K Open in editor and settings sheet | open |
| file.keep | Download or save a workspace file. | W D M | day | Ctrl+K Save file or Open externally | open |
| file.docs | Read a Markdown, office, PDF, EPUB or tabular file. | W D M | week | Text view where available or b for browser or document viewer | open |
| file.media | Open a workspace image, SVG, audio, video or HTML file. | W D M | week | b for browser or configured viewer | open |
| file.archive | Browse an archive, unlock an encrypted ZIP with its password and open an entry. | W D M | week | Archive sheet and password prompt or external viewer | open |
| file.views | Keep another file or thread in reach and reopen the last closed view. | W D | day | Ctrl+K Open beside and Reopen view | open |

## 4. Git and pull requests

Needs **1–3** for the full review flow. The status and commit work can start with **1**. Runtime: `state/vcs`, `state/gitActions`, `state/pullRequests`, `state/issues`, `state/sourceControl`, `pullRequestReviewDrafts`, `pullRequestChecks`, `threadPullRequests`. RPC: `subscribeVcsStatus`, `vcs.pull`, `vcs.createRef`, `vcs.switchRef`, `git.runStackedAction`, `git.preparePullRequestThread`, `pullRequests.list`, `pullRequests.detail`, `pullRequests.checks`, `pullRequests.submitReview`, `pullRequests.runAction`, `issues.list`, `issues.update`, `sourceControl.signInStart`. Sources: [source-control guide](../../docs/user/source-control.md), [web PR route](../web/src/routes/_chat.pull-requests.tsx), [Nitro PR screens](../mobile-nitro/src/features/pull-requests), [issue screens](../mobile-nitro/src/features/issues), [RPC actions](../../packages/contracts/src/rpc.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| git.status | See branch, dirty files, ahead and behind counts, and repository status. | W D M | day | Status rule and Git sheet | open |
| git.branch | List, create and switch branches, including remote refs. | W D M | day | Ctrl+K Branch sheet | open |
| git.sync | Pull remote changes or push the current branch and see the result. | W D M | day | Git sheet with progress line | open |
| git.commit | Commit selected work with a typed or generated message and answer any hook approval. | W D M | day | Commit sheet and approval sheet | open |
| git.init | Initialize source control or publish a local repository to a configured forge. | W D M | week | Ctrl+K Publish repository sheet | open |
| forge.account | Sign in, switch source-control accounts or add or remove a scoped token and custom forge host. | W D M | rare | Account sheet and browser sign-in | open |
| forge.tracker | Connect an issue tracker and bind it to a project. | W D M | rare | Tracker settings sheet and browser sign-in | open |

### Pull request review

Needs **2** and the forge-account part of **4**. Runtime: `state/pullRequests`, `state/pullRequestRefreshes`, `threadPullRequests`, `pullRequestReviewDrafts`. RPC: `pullRequests.list`, `pullRequests.detail`, `pullRequests.checks`, `pullRequests.reviewGuide`, `pullRequests.submitReview`, `pullRequests.runAction`.

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| pr.list | Browse, filter and sort pull requests and save or reload a view. | W D M | day | Pull requests sheet | open |
| pr.detail | Read a pull request's description, commits, files, participants, discussion and stack. | W D M | day | Pull request sheet with Enter for detail | open |
| pr.checks | See the current check states and open logs or artifacts. | W D M | day | Checks lines and b for forge details | open |
| pr.create | Create a pull request, choose base and draft status and edit its generated or typed title and body. | W D M | day | Create pull request sheet | open |
| pr.metadata | Edit a pull request's title, body, labels or reviewers and change its draft status. | W D M | day | Pull request Actions sheet | open |
| pr.link | Link or unlink a PR, copy its reference and start or open a thread for it. | W D M | day | Ctrl+K PR actions and c | open |
| pr.watch | Watch or stop watching a linked PR and see whether its checks bring the thread back. | W D M | day | Thread Actions sheet and status line | open |
| pr.review-files | Review PR changes and mark files viewed or unviewed. | W D M | day | Diff and viewed-status action | open |
| pr.review-guide | Generate or follow a review guide and jump to the code for each point. | W D M | week | Guide sheet and Enter to diff | open |
| pr.review-submit | Draft inline comments, then submit approval, a change request or a comment review. | W D M | day | i on a line and Submit review sheet | open |
| pr.discuss | Post or edit a comment, reply, react, or resolve and reopen an inline discussion. | W D M | day | Discussion lines and Actions sheet | open |
| pr.ask | Ask an agent about a pull request or selected changes and keep the exact file reference. | W D M | day | PR Actions and draft context line | open |
| pr.merge | Merge with an available method or close and reopen a pull request. | W D M | day | PR Actions and confirmation sheet | open |

### Issues and triage

Needs **1** and a configured tracker from **4**. Runtime: `state/issues`, `state/issueTrackers`, `state/triageTarget`. RPC: `issues.list`, `issues.detail`, `issues.create`, `issues.update`, `issues.comment`, `server.prepareTriage`.

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| issue.list | Find issues by project or saved filter and read the chosen issue and its discussion. | W D M | day | Issues sheet with filter line | open |
| issue.manage | Create an issue from a template or edit its fields, assignment, labels and state. | W D M | week | Issue Actions sheet | open |
| issue.discuss | Comment or react on an issue. | W D M | week | Issue discussion and comment sheet | open |
| issue.thread | Link or unlink an issue, start work on it or ask an agent to triage it. | W D M | week | Ctrl+K Link issue or Triage sheet | open |
| issue.workflows | See the workflow runs and threads associated with an issue and open them. | W D M | week | Issue detail lines and Enter | open |

## 5. Search

Needs **1**, plus **3** to open file matches. Runtime: `state/threadSearch`, `threadMessageJump`, `projectContentSearch`, `searchQueryHistory`, `state/threadTagFilter`. RPC: `orchestration.searchThreads`, `orchestration.searchThreadStream`, `projects.searchEntries`, `projects.searchContents`, `orchestration.getOlderSettledThreads`. Sources: [web palette](../web/src/components/CommandPaletteContent.tsx), [web palette actions](../web/src/components/CommandPalette.tsx), [Nitro keyboard actions](../mobile-nitro/src/features/keyboard/commandPaletteItems.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| search.commands | Find and run an available command and learn its key. | W D M | hour | Ctrl+K and key hint | open |
| search.threads | Find threads by title or content in the same order as the desktop search. | W D M | hour | Ctrl+K and Enter | open |
| search.recent | Reuse or clear a recent thread search. | W D M | day | Ctrl+K search history sheet | open |
| search.thread | Find text inside the current conversation and jump to an older match. | W D M | day | Ctrl+F and next/previous match | open |
| search.filter | Narrow the thread list to matching projects, hosts, tags or work states. | W D M | day | f filter sheet | open |
| search.files | Find project files by name or search their contents, then jump to a match. | W D M | day | Ctrl+K Find file or Search project | open |
| search.settings | Find a setting by name and open it at the right scope. | W D M | week | Ctrl+K Settings search | open |
| search.models | Filter models across providers and jump to a provider or a numbered model. | W D M | hour | Ctrl+O filtered sheet with number hints | open |

## 6. New threads with projects and worktrees

Needs **1** and **4** for branch and repository selection. Runtime: `state/newThreadProject`, `state/projects`, `state/projectCommands`, `state/projectTrackedFolders`, `state/workspace`, `state/vcs`, `worktreeSetup`. RPC: `orchestration.launchThread`, `projects.ensureScratch`, `projects.createNew`, `projects.createFromThread`, `projects.mutate`, `projectClone.start`, `projectClone.cancel`, `projectClone.retry`, `vcs.createWorktree`, `threads.moveWorkspace`, `workspace.addTaskFolderRepository`, `workspace.approveLayoutCommands`, `subscribeWorktreeSetup`. Sources: [sidebar action menu](../web/src/hooks/useThreadActionMenu.ts), [project settings](../web/src/components/settings/ProjectSettingsPanel.tsx), [multi-repo paths](../../docs/user/multi-repo-projects.md), [worktree setup](../../docs/user/t3-json.md).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| new.workspace | Start in a project folder, an existing branch or worktree, a new worktree or a scratch workspace. | W D M | day | Ctrl+N workspace sheet and box | open |
| new.on-branch | Start a new thread on the branch or in the group of an existing thread. | W D M | day | Ctrl+K New on branch or group | open |
| new.background | Send and continue in a new or next thread, or start a thread in the background. | W D | day | Ctrl+K Send and move sheet | open |
| new.multimodel | Send one prompt to several selected models as separate threads. | W D | week | Ctrl+O multi-model sheet | open |
| project.add | Register a local folder or create a new project folder. | W D M | week | Ctrl+K Add project sheet | open |
| project.clone | Find or paste a repository to clone, track progress and retry or cancel while keeping an unsent prompt. | W D M | week | Clone project sheet and progress line | open |
| project.organize | Rename, identify, pin, reorder, archive or restore projects. | W D M | week | Project Actions sheet | open |
| project.remove | Forget a project and decide what to do with its threads. | W D M | rare | Project removal sheet | open |
| project.folders | Track several repositories, submodules or external folders under one project. | W D M | week | Project repositories sheet | open |
| project.fromthread | Turn an existing thread workspace into a project. | W D M | week | Thread Actions sheet | open |
| project.open | Open a project's folder or settings directly from the project or thread actions. | W D M | day | Ctrl+K Project sheet | open |
| worktree.move | Move a thread between local and worktree checkouts and inspect the resulting path. | W D M | week | Thread workspace sheet | open |
| worktree.setup | Check or cancel worktree setup and approve custom layout commands when prompted. | W D M | day | Setup conversation line and approval sheet | open |
| worktree.clean | Remove an unused worktree and see why a worktree is kept. | W D M | week | Worktree Actions sheet | open |

## 7. Checkpoints

Needs **1–2**. Runtime: `state/threadCheckpoints`, `state/threadUndo`, `state/checkpointDiff`, `sideThread`. RPC: `orchestration.getTurnDiff`, `orchestration.dispatchCommand` (`checkpoint.rollback`), `orchestration.launchThread`. Sources: [prompt editing](../../docs/user/composer.md#edit-an-earlier-prompt), [checkpoint dispatch](../../packages/contracts/src/orchestrationV2.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| checkpoint.edit | Edit an earlier prompt and choose whether to restore the workspace before resending. | W D M | day | e on a prompt and confirmation sheet | open |
| checkpoint.rewind | Rewind the conversation to a chosen point and choose whether to restore its files. | W D M | week | Ctrl+K Rewind sheet | open |
| checkpoint.fork | Branch from a selected point into a separate thread and keep the original conversation. | W D M | week | Ctrl+K Fork from here | open |
| checkpoint.merge-back | Bring the result of a fork back into the source thread. | W D M | week | Ctrl+K Merge back to source and status line | open |

## 8. Terminals

Needs **1**, plus **6** for workspace setup and scripts. Runtime: `state/terminal`, `state/terminalSession`, `state/terminalOutput`, `state/commandOutput`, `mobileTerminalInput`. RPC: `terminal.open`, `terminal.attach`, `terminal.write`, `terminal.resize`, `terminal.clear`, `terminal.close`, `subscribeTerminalMetadata`, `orchestration.subscribeCommandOutput`. Sources: [terminal guide](../../docs/user/terminal.md), [web terminal actions](../web/src/components/terminal/useThreadTerminalActions.ts), [Nitro terminal menu](../mobile-nitro/src/features/terminal/useThreadTerminalMenu.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| terminal.attach | Start, name, switch or reattach an interactive shell in the thread workspace. | W D M | day | Ctrl+K Terminal sheet and attached PTY | open |
| terminal.layout | View multiple shells, move among them or enlarge and hide a shell view. | W D | day | Ctrl+K Terminal layout and full-screen fallback | open |
| terminal.keys | Send control keys, paste, resize and use terminal programs inside the attached shell. | W D M | day | PTY with visible detach key | open |
| terminal.output | Read scrollback, copy terminal output and follow a link from it. | W D M | day | Paging, c and b | open |
| terminal.close | Clear output, detach while keeping the shell alive or close the shell. | W D M | day | Terminal Actions sheet | open |
| terminal.script | Run a named project action and show the active subprocess in the thread list. | W D M | day | Ctrl+K project action and red running-command symbol | open |
| terminal.defaults | Choose shell, working folder, scrollback and close confirmation. | W D M | week | Terminal settings sheet | open |

## 9. Attachments and images

Needs **1** and **3**. Runtime: `state/attachmentUploads`, `state/attachments`, `state/composerPathSearch`, `state/pendingUserInput`, `composerEditor`, `mediaActions`, `imageAttachmentSize`. RPC: `attachments.createUploadUrl`, `attachments.delete`, `assets.createUrl`, `assets.persistChatAttachments`, `orchestration.dispatchCommand` (`message.dispatch`, `runtime-request.respond`). Sources: [composer context](../../docs/user/composer.md), [question attachments](../../docs/user/question-attachments.md), [mobile share-in](../mobile/src/features/sharing), [Nitro attachment preferences](../mobile-nitro/src/features/settings/PreferencePages.tsx), [desktop file drag](../desktop/src/ipc/methods/fileDrag.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| attach.add | Attach, remove and retry a file or image upload from the local machine with its progress visible. | W D M | day | Ctrl+K Attach sheet and attachment line | open |
| attach.paste | Paste a clipboard image or promote a large pasted excerpt to a file attachment. | W D | day | Box paste and attachment line, Attach file fallback | open |
| attach.folder | Give the agent a reference to a local folder without uploading its contents. | D | week | Attach folder sheet | open |
| attach.resize | Choose whether to shrink images before upload or keep the original dimensions. | M | week | Attachment preferences sheet | open |
| attach.offline | Keep attachment bytes with an offline draft and send them when the host returns. | M | day | Offline box and resumable upload line | open |
| attach.reference | Mention a file, folder, project, thread, model or PR in the prompt and reopen its source. | W D M | day | @ or Ctrl+K reference sheet, # for PRs | open |
| attach.context | Add copied terminal output, a diff comment or another source excerpt as context. | W D M | day | c then Ctrl+K Add context to box | open |
| attach.question | Attach a file or picture to an answer to a specific agent question. | W D M | week | Question sheet and Attach file | open |
| attach.view | Preview, unlock, download or open attachments and save images or videos from replies. | W D M | day | Enter on attachment or b for external viewer | open |
| attach.share | Send content from another app into a draft or new thread. | D M | week | Attach path or paste, with phone share sheet for OS share targets | open |

## 10. Queue and subagents

Needs **1**; **7** for editing earlier turns and **9** for editing queued attachments. Runtime: `state/threadCommandQueue`, `queuedRunEdit`, `state/threadExecution`, `state/resumeThread`, `state/threadSubagents`, `state/subagentRuntime`, `state/threadFamilies`, `sideThread`, `providerSkills`. RPC: `orchestration.dispatchCommand`, `orchestration.getThreadFamily`, `orchestration.getNativeChildWork`, `orchestration.subscribePromptSuggestion`, `orchestration.forceStopThread`. Sources: [composer commands and queue](../../docs/user/composer.md), [subagents guide](../../docs/user/subagents.md), [mobile composer commands](../mobile-nitro/src/features/thread/composerLocalCommands.ts), [web chat actions](../web/src/lib/chatThreadActions.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| queue.edit | Edit a queued message and its attachments without overwriting the unsent draft. | W D M | day | e on a queued line | open |
| queue.edit-started | Learn at once that a queued message started or was removed while you edited it, and keep the edited text. | M | week | Sentence above the box, text back in the empty box | open |
| queue.order | Reorder or remove queued messages. | W D M | day | Queued line Actions sheet and x | open |
| queue.now | Send or steer a queued message now or move a slash command ahead of later work. | W D M | day | Enter on queued line, empty box Ctrl+S | open |
| queue.resume | Resume a held queue and continue an interrupted turn where the provider allows it. | W D M | day | Queue status line and Resume sheet | open |
| queue.recover | Retry a failed launch or continue a failed or rate-limited run with an eligible model. | W D M | day | Error or Limited line and recovery sheet | open |
| queue.plan | Read a plan and implement it here or in a new thread, or ask for changes. | W D M | day | Plan sheet, 1/2 or Tab and box | open |
| queue.goal | Set, inspect, pause, resume or clear a supported provider goal. | W D M | day | /goal sheet and goal line | open |
| subagent.watch | Follow native or delegated subagent work and jump to its conversation or back to the parent. | W D M | day | Subagent line and Enter | open |
| subagent.stop | Stop an individual subagent or cancel its pending background work. | W D M | day | Subagent Actions sheet | open |
| subagent.side | Ask a side question in a separate chat and return to the original conversation. | W D M | day | Ctrl+K Side chat, conversation line and Esc | open |
| subagent.open-question | Answer a question a finished subagent left open, which starts new work there. | W D M | week | Subagent line and Enter into its conversation | open |
| subagent.linked-output | Open the steps of a thread on a linked machine and read their output. | W D M | week | Enter on a step of the linked thread | open |
| composer.recall | Recall a previous prompt, stash or restore a draft, or quote the selected reply. | W D M | day | Up in the box, c and Ctrl+K stash/quote | open |
| composer.suggest | Use or dismiss a suggested next prompt. | W D M | day | Suggested prompt sheet | open |
| composer.commands | Run provider slash commands or invoke and expand skills in the prompt. | W D M | day | /, $ or Ctrl+K suggestions sheet | open |
| composer.context | Compact the current session, restart it or send in a fresh context. | W D M | week | Ctrl+K session actions and New session line | open |
| composer.secret | Answer a secret request or securely insert an authorized secret reference. | W D M | week | Masked secret sheet | open |
| composer.feedback | Respond to a feedback request or send provider feedback when supported. | W D M | rare | Feedback sheet | open |

## 11. Settings and thread management

Needs **1**, with settings for files, diffs, source control, worktrees and terminals applied when **2–8** are available. Runtime: `scopedSettings`, `state/sharedSettings`, `settingsSaveQueue`, `state/threadCommands`, `state/threadGroups`, `state/threadLifecycle`, `state/archivedThreads`, `toolsSettings`, `mcpServerForm`. RPC: `server.getSettings`, `server.updateSettings`, `server.upsertKeybinding`, `server.removeKeybinding`, `orchestration.getArchivedShellSnapshot`, `orchestration.dispatchCommand`, `tools.list`, `mcpGateway.servers`, `mcpGateway.signInStart`, `server.checkSecretSource`. Sources: [settings schema](../../packages/contracts/src/settings.ts), [keybindings](../../packages/contracts/src/keybindings.ts), [web settings components](../web/src/components/settings), [Nitro settings](../mobile-nitro/src/features/settings), [web thread actions](../web/src/hooks/useThreadActionMenu.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| thread.rename | Rename a thread manually or regenerate its title. | W D M | day | r or Regenerate title in Actions | open |
| thread.pin | Pin or unpin a thread and reorder pinned or active work. | W D M | day | m Actions and Move up/down | open |
| thread.group | Group or ungroup threads and add or remove tags. | W D M | day | m Organize sheet | open |
| thread.group-edit | Name, recolour or reorder a group and collapse or disband it. | W D M | week | Group Actions sheet | open |
| thread.unread | Mark a thread read or unread and see the flag change. | W D M | day | List u and state symbol | open |
| thread.auto-settle | Override automatic settlement for a thread. | W D M | week | m Auto-settle sheet | open |
| thread.archive | Archive and restore threads, including a selection of several threads. | W D M | day | m Archive and Ctrl+K Archived threads | open |
| thread.select | Select several threads and apply a shared organize, settle, snooze or delete action. | W D M | day | List selection and Actions sheet | open |
| thread.delete | Permanently delete a thread with an explicit confirmation. | W D M | week | m Delete and confirmation sheet | open |
| thread.reference | Copy the thread link or ID, its branch name or its workspace path. | W D M | day | m Copy sheet | open |
| thread.linked | See the issues, pull requests, child threads and live servers attached to a thread and open the one you need. | W D M | day | Thread details sheet and Enter | open |
| thread.details | Inspect and configure which thread details are shown, including context, usage and links. | W D M | day | Ctrl+K Thread details sheet | open |
| thread.popout | Read or work in a thread in its own window. | D | week | Ctrl+K Open in new terminal, thread launch command fallback | open |

### Client preferences

Needs **1** and **5** for discoverability. Runtime: `scopedSettings`, `keybindingWhen`, `state/threadListLayout`, `state/sharedSettings`. RPC: `server.getSettings`, `server.upsertKeybinding`, `server.removeKeybinding`.

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| settings.scope | View, change and reset inherited environment or project settings at the intended scope. | W D M | week | Settings sheet with scope selector | open |
| settings.keys | Change or reset bindings, set when they apply and see conflicts or available keys. | W D M | week | Ctrl+K Keybindings and ? sheet | open |
| settings.keys-invalid | See which shortcut in T3's keybindings.json is wrong and remove it. The file is for T3's own apps, not for this program; it is changed in their Settings, Keybindings, or on the machine in ~/.t3/userdata/keybindings.json. | W D | rare | Names the shortcut and the wrong part, and where to change it | open |
| settings.layout | Hide and resize the list and choose which metadata appears on thread rows. | W D M | week | w/+/- and Thread rows sheet | open |
| settings.order | Change thread or project ordering, optional grouping, hidden tags and the Working section. | W D M | week | Thread list settings sheet | open |
| settings.theme | Follow the terminal theme or set a palette, contrast, light or dark mode and plain or icon symbols. | W D M | week | Ctrl+K Appearance sheet with ANSI and NO_COLOR fallback | open |
| settings.theme-share | Create, import, edit, publish or restore a theme across clients. | W D | rare | Theme sheet and browser editor for graphical theme assets | open |
| settings.broadcast | Hide detected sensitive values on screen while presenting the app. | W D | week | Ctrl+K Broadcast mode | open |
| settings.text | Set text styles, wrapping, density, time format, panel motion and language. | W D M | week | Appearance and Language sheets, terminal font control where required | open |
| settings.reader | Choose what the screen reader announces and whether the terminal title shows activity. | W D M | rare | Accessibility sheet and status line | open |
| settings.chat | Choose send and follow-up defaults, draft formatting, initial reading position, and how work and tool calls are folded. | W D M | week | Chat preferences sheet | open |
| settings.render | Choose whether replies render math and how rich replies and context appear. | W D M | week | Chat rendering sheet with source fallback | open |
| settings.panels | Choose where file and PR links and side chats open and whether new activity opens a view automatically. | W D | week | View behavior sheet | open |
| settings.confirm | Choose which thread, shell and quit actions ask for confirmation. | W D M | rare | Confirmations sheet | open |

### Host and project preferences

Needs **1** and the workspace part of **6** to exercise project overrides. Runtime: `scopedSettings`, `toolsSettings`, `mcpServerForm`, `worktreeCleanupSettings`. RPC: `server.getSettings`, `server.updateSettings`, `tools.list`, `mcpGateway.signInStart`, `server.checkSecretSource`.

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| settings.settle | Configure automatic settling, PR exceptions and when or how long to snooze threads. | W D M | week | Thread rules and Snooze presets sheets | open |
| settings.rate-limit | Configure snooze and automatic continuation for usage-limited threads. | W D M | week | Follow-up settings sheet | open |
| settings.worktree | Set worktree location, checkout source, submodule handling, branch naming and cleanup rules. | W D M | week | Worktree settings sheet | open |
| settings.scripts | Configure project actions, setup and settlement hooks and automatic pull. | W D M | week | Project Actions settings sheet | open |
| settings.git | Set commit and PR writing style, code review guide instructions, merge method and agent attribution. | W D M | week | Source control settings sheet | open |
| settings.tools | Enable MCP servers and skills for the appropriate provider, project or thread and sign in where needed. | W D M | week | Tools sheet and browser sign-in | open |
| settings.tool-approval | Review or remove saved tool approvals and control which MCP tools are available. | W D M | week | Tools and Approvals settings sheets | open |
| settings.secrets | Configure a secret source, test its connection and choose references without revealing secret values. | W D M | week | Secrets sheet with masked inputs | open |
| settings.secret-show | Show what is typed into a secret field, and hide it again. | W D M | week | Tab in the line of a secret | open |
| settings.background | Tune background polling, streaming cadence, compaction, retention and sleep behavior. | W D M | rare | Host behavior settings sheet | open |
| settings.labs | Enable and disable available experimental features for their supported scopes. | W D M | rare | Labs settings sheet | open |
| settings.navigation | Choose which destinations appear in the client's main navigation. | W D M | rare | Ctrl+K Navigation settings | open |

## 12. Providers and usage

Needs **1** and **11**. Runtime: `providersMatrix`, `providerInstall`, `providerSignIn`, `providerInstanceSettings`, `providerModels`, `modelOptionMemory`, `textGenerators`, `state/usage`, `usageSources`, `acpSessions`. RPC: `provider.install.start`, `provider.install.subscribe`, `provider.auth.start`, `provider.auth.respond`, `provider.auth.logout`, `server.searchAcpRegistry`, `server.updateProvider`, `server.updateSettings`, `server.getUsageSummary`, `server.refreshUsageRates`, `server.listTextGeneratorModels`. Sources: [provider setup and accounts](../web/src/components/settings/ProviderSettingsPanel.tsx), [mobile provider screens](../mobile-nitro/src/features/settings), [usage guide](../../docs/user/usage.md), [text generation](../../docs/user/text-generation.md).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| provider.install | Add, install, update or remove a provider or ACP registry agent and see progress. | W D M | week | Providers sheet and progress lines | open |
| provider.configure | Configure an instance's name, executable, arguments, env vars, profile and project availability. | W D M | week | Provider settings sheet | open |
| provider.signin | Sign in with an available provider account flow, answer its prompt and sign out. | W D M | week | Provider auth sheet or browser | open |
| provider.accounts | Add, switch, reconnect or remove provider accounts or profiles. | W D M | week | Provider accounts sheet | open |
| provider.health | Check provider health, refresh availability and see what setup or update is required. | W D M | week | Providers sheet and Ctrl+K Refresh | open |
| provider.updates | Choose whether the environment checks for or installs provider updates automatically. | W D M | week | Provider update settings sheet | open |
| provider.catalog | Browse, hide, order, favorite or add and edit available models. | W D M | week | Models settings sheet and Ctrl+O | open |
| provider.defaults | Set default and fallback models and title-generation behavior for new work. | W D M | week | Model defaults sheet | open |
| provider.sessions | Import an available provider session or manage imported and ACP registry sessions. | W D M | rare | Ctrl+K Import session sheet | open |
| provider.generators | Configure and test text-generation endpoints and select models for titles, commits, guides or voice cleanup. | W D M | week | Text generators sheet | open |
| usage.limits | Read current account limits, reset times and credit availability. | W D M | day | Ctrl+K Usage limits sheet and status line | open |
| usage.report | Inspect token counts and costs by period, provider, project or thread. | W D M | week | Usage sheet, time filters and text table | open |
| usage.sources | Set which usage sources and accounts supply limits. | W D M | week | Usage sources sheet | open |
| usage.rates | Refresh prices, configure estimates and choose the history to retain. | W D M | rare | Usage settings sheet | open |

## 13. Several environments

Needs **1**, plus **4** for PR routing and **6** for host-aware project placement. Runtime: `connection/catalog`, `connection/routes`, `connection/diagnosis`, `state/connections`, `state/peerLinks`, `accessSettings`, `cloudLink`, `load-balancing`, `handoff`. RPC: `server.probe`, `subscribeAuthAccess`, `peerLinks.list`, `peerLinks.link`, `peerLinks.unlink`, `peerLinks.subscribeThread`, `peerLinks.answerRequest`, `threadHandoff.options`, `threadHandoff.start`, `threadHandoff.adopt`, `pullRequests.routing`; [environment HTTP contracts](../../packages/contracts/src/environmentHttp.ts) handle pairing and sessions. Sources: [remote access](../../docs/user/remote-access.md), [desktop SSH IPC](../desktop/src/ipc/methods/sshEnvironment.ts), [web connection settings](../web/src/components/settings/ConnectionsSettings.tsx), [Nitro environment settings](../mobile-nitro/src/features/settings/EnvironmentsScreen.tsx).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| env.connect | Sign in to T3 Connect and link or unlink a host or account. | W D M | rare | Connect sheet and browser authorization | open |
| env.routes | Add or edit direct routes, choose a working route, reconnect or forget an environment. | W D M | week | Ctrl+K Environments and Routes sheets | open |
| env.ssh | Connect through SSH and let T3 start or adopt a server and forward its connection. | D | week | SSH host sheet and OS SSH authentication | open |
| env.identity | Name a host, change its icon, inspect its addresses and copy its MCP URL. | W D M | week | Environment detail sheet and c | open |
| env.access | Create a scoped pairing link and list, approve or revoke client sessions and device access. | W D M | week | Access sheet and Copy pairing link | open |
| env.expose | Choose the host's network exposure or disable the desktop app's local environment. | D | rare | Local server sheet or desktop handoff | open |
| env.forward | Start or stop a port forward and copy or open its local address. | W D | day | Ctrl+K Forwarded ports sheet and b | open |
| env.pick | Choose or cycle the host for the next thread or configure automatic placement. | W D | day | Ctrl+K Host sheet | open |
| env.link | Link or unlink two environments, approve requested access and choose the permitted level. | W D M | week | Linked environments and request sheets | open |
| env.reader | Read a linked environment's threads and open the original on the owning host. | W D M | day | Linked thread row and Enter | open |
| env.handoff | Continue a thread on another environment or with another provider and inspect the handoff status. | W D M | week | Ctrl+K Continue elsewhere sheet and handoff line | open |
| env.routing | Route shared pull requests to selected environments and inspect the routing identity. | W D M | week | PR routing settings sheet | open |
| env.remote-agent | Authorize or revoke an outside agent's MCP connection or answer a request to link environments. | W D M | week | Access sheet and approval line | open |
| env.diagnose | See why a host is unavailable and update an incompatible host when it offers an update. | W D M | week | Status rule and Environment diagnosis sheet | open |

## 14. Scheduled tasks and workflows

Needs **1** and **6**; **13** adds remote targets. Runtime: `scheduledTaskDestination`, `scheduledTaskModel`, `scheduledTaskTimeZone`, `scheduledTaskWebhook`, `workflows`, `state/threadWorkflows`. RPC: `scheduledTasks.subscribe`, `scheduledTasks.upsert`, `scheduledTasks.setEnabled`, `scheduledTasks.runNow`, `scheduledTasks.delete`, `scheduledTasks.rotateWebhookToken`, `scheduledTasks.listWebhookDeliveries`, `workflows.subscribe`, `workflows.answer`, `workflows.resume`, `workflows.cancel`, `workflows.saveDefinition`. Sources: [schedule and webhook guide](../../docs/user/project-settings.md#scheduled-tasks-and-webhooks), [workflows guide](../../docs/user/workflows.md), [web task settings](../web/src/components/settings/ScheduledTasksSettings.tsx), [Nitro workflow screens](../mobile-nitro/src/features/workflows).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| schedule.list | List scheduled tasks and see their next and last runs. | W D M | week | Ctrl+K Scheduled tasks sheet | open |
| schedule.edit | Create or edit a one-time or repeating prompt with its timing, host, model, target, workspace and delivery options. | W D M | week | Schedule editor sheet | open |
| schedule.control | Pause, re-enable, run now or delete a scheduled task. | W D M | week | Schedule Actions sheet | open |
| schedule.webhook | Set up a webhook filter, dedupe and credentials, rotate its token and inspect deliveries. | W D M | week | Webhook settings and delivery sheets | open |
| workflow.runs | Find workflow runs and read their stages, results and linked threads. | W D M | day | Ctrl+K Workflows and conversation lines | open |
| workflow.control | Answer workflow questions or approvals and resume or cancel a run. | W D M | week | Workflow request sheet and Actions | open |
| workflow.definitions | Inspect or edit available workflow definitions where the UI exposes them. | W D | rare | Workflow definition sheet and configured editor | open |

## 15. Notifications

Needs **1**; **13** for remote activity publishing and mobile push. Runtime: `state/threadActivityAnnouncement`, `state/threadAlertKinds`, `state/threadInbox`, `state/auth`. Transport: `subscribeAuthAccess` and the [relay activity and device contracts](../../packages/contracts/src/relay.ts); local notification, OS push and Live Activities use client bridges. Sources: [notification guide](../../docs/user/mobile-notifications.md), [desktop IPC badge](../desktop/src/ipc/methods/notificationBadge.ts), [Nitro push registration](../mobile-nitro/src/features/notifications/pushRegistration.ts), [Nitro feedback settings](../mobile-nitro/src/features/settings/PreferencePages.tsx), [web notification settings](../web/src/components/settings/NotificationSettings.tsx).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| notify.local | Choose in-app or system alerts for work that needs you and jump to the thread from an alert. | W D M | day | Optional bell, terminal title, Ctrl+G and OS notification bridge | open |
| notify.publish | Allow or stop the host publishing agent activity for your other devices. | W D M | week | Access and Notifications sheets | open |
| notify.haptics | Choose whether the phone vibrates as replies stream. | M | week | Phone feedback settings handoff for the device's haptics engine | open |
| notify.mobile | Enable push alerts or live progress and open the matching thread from the phone's alert. | M | day | Phone handoff from Notifications sheet for platform registration | open |

## 16. Everything else

### Browser and device previews

Needs **1**, with **9** for sending captured context and **13** for remote routes. Runtime: `state/preview`, `state/previewTunnel`, `preview/serverBrowserStream`, `state/device`, `device/hubAccess`. RPC: `preview.open`, `preview.list`, `preview.adjust`, `preview.close`, `subscribePreviewEvents`, `device.configure`, `device.list`, `device.open`, `device.action`, `device.close`. Sources: [browser](../../docs/user/browser.md), [browser import](../../docs/user/browser-import.md), [devices](../../docs/user/devices.md), [desktop preview IPC](../desktop/src/ipc/methods/preview.ts), [mobile preview streams](../mobile/src/features/browser).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| browser.open | Open a thread's URL or forwarded localhost port and share the preview across clients. | W D M | day | Ctrl+K Preview sheet and b | open |
| browser.tabs | Switch, close and reopen preview tabs, then navigate, reload, zoom or find in a page. | W D M | day | Preview sheet and browser controls | open |
| browser.profile | Create or clear a browser profile, choose its link and search defaults, and import supported browser sessions. | D | week | Browser settings sheet and desktop import handoff | open |
| browser.viewport | Emulate a device viewport and change preview appearance. | W D M | week | Preview settings sheet and browser | open |
| browser.capture | Pick or annotate an element, take a screenshot or record the page and attach it to a prompt. | D | day | b to browser capture and return to box | open |
| browser.access | Allow or block agent browser access and control preview tunneling or a forwarded server. | W D M | week | Host or project access sheet and preview action | open |
| browser.take-control | Take and release control of the same preview an agent is using. | W D | day | Browser handoff and Take control action | open |
| device.sources | Configure a device source, SSH host or supported device service and test its connection. | W D M | rare | Devices settings sheet | open |
| device.control | Open, inspect and control a simulator or physical device and close or stop it. | W D M | week | Devices sheet and browser device controls | open |
| device.capture | Capture the device screen or attach interaction context to a prompt. | W D M | week | Browser device view and return to box | open |
| device.access | Choose whether the agent can use devices in the selected environment or project. | W D M | week | Project access sheet | open |

### Sharing, voice and OS actions

Needs **1**, **9** for file/capture exchange and **13** for remote sharing. Runtime: `state/guestShare`, `sharedThreads`, `promptLinks`, `state/mcpApps`, `htmlRenderCitation`, `voice-input`, `readAloud`, `mediaActions`. RPC: `guestShare.create`, `guestShare.list`, `orchestration.dispatchCommand`, `mcpApps.callTool`, `mcpApps.readResource`, `homeWidgetsSubscribe`, `homeWidgets.applyEdits`, `homeWidgets.delete`; speech and desktop capture also use local bridges. Sources: [guest links](../../docs/user/guest-links.md), [visual replies](../../docs/user/html-renders.md), [voice input](../../docs/user/voice-input.md), [SnapShot](../../docs/user/snap-shot.md), [phone widgets](../../docs/user/home-screen-widgets.md), [native shortcuts](../mobile-nitro/ios/T3Intents/T3AppShortcuts.swift), [desktop menu](../desktop/src/window/DesktopApplicationMenu.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| share.guest | Create or revoke a guest link and see which threads are shared. | W D M | week | Ctrl+K Guest access sheet | open |
| share.guest-input | Read a shared thread as a guest or send a guest message for the owner to accept or dismiss. | W D M | week | b for guest access, owner decision sheet | open |
| share.prompt | Create or open a link that pre-fills a draft with a prompt. | W D M | week | Ctrl+K Copy or Open prompt link | open |
| share.visual | Open a visual reply or interact with an embedded MCP app while retaining thread context. | W D M | week | Conversation line and b to authenticated browser view | open |
| voice.dictate | Record, review and insert dictated text into a prompt. | W D M | day | Ctrl+K Dictate sheet and OS microphone or phone | open |
| voice.configure | Choose microphone, shortcut, transcription host or model, language and cleanup rules. | W D M | week | Voice settings sheet and OS microphone picker if needed | open |
| voice.listen | Have replies read aloud and control voice, playback and automatic reading. | W D M | day | Ctrl+K Read aloud and playback sheet | open |
| os.capture | Capture a window or region with optional accessibility text into a draft and choose the capture shortcut and sound or flash feedback. | D | week | Ctrl+K Capture and OS capture picker or desktop SnapShot | open |
| os.widget | View, place, interact with or remove a phone widget for activity, usage or an agent's data. | M | week | Conversation line and Open on phone for launcher placement | open |
| os.shortcuts | Start or send a chat, check agents or run a scheduled task through a system shortcut. | M | week | Terminal launch commands and phone shortcut handoff | open |
| os.window | Change terminal size or arrangement, show or hide the client and manage its windows. | D | week | Terminal emulator window controls and Ctrl+K view actions | open |
| os.tray | Keep T3 running when its window is closed and restore it from the system tray. | D | week | Keep host service running and relaunch, or open desktop tray controls | open |
| os.frontend | Try a custom frontend, reload it or return to the built-in desktop frontend. | D | rare | Ctrl+K Open desktop frontend settings because Electron owns the window | open |
| os.links | Choose which app receives T3 or browser links and open external links with the default handler. | D | rare | Ctrl+K Open OS link settings and b | open |
| os.cli | Install or repair the host's T3 command and open a project from another shell. | D | rare | Ctrl+K CLI setup instructions or existing host command | open |
| os.wsl | Choose and connect a WSL environment supported by desktop. | D | rare | Run inside the selected WSL distro or open desktop WSL setup | open |

### Maintenance and diagnostics

Needs **1** and **13** for remote operations. Runtime: `state/server`, `connection/diagnosis`, `hostStorage`, `updateServers`, `state/wrapped`, `processSignal`. RPC: `server.getTraceDiagnostics`, `server.getProcessDiagnostics`, `server.getHostResources`, `server.signalProcess`, `server.getDatabaseStorage`, `server.runStorageCleanup`, `server.reclaimDatabaseSpace`, `server.updateServerWithProgress`, `server.setTelemetryTier`, `server.getWrappedHistory`. Sources: [diagnostics](../../docs/user/diagnostics.md), [updates](../../docs/user/updating.md), [host CLI](../../docs/user/cli.md), [web diagnostics](../web/src/components/settings/DiagnosticsSettings.tsx), [desktop updates IPC](../desktop/src/ipc/methods/updates.ts).

| ID | Ability | Where | Use | Terminal form | State |
| --- | --- | --- | --- | --- | --- |
| host.update | Check for updates, choose a release track and update the app or connected servers. | W D M | week | Update sheet and platform updater handoff | open |
| host.restart | Restart or stop the host and choose whether supported threads resume after restart. | W D M | rare | Host Actions sheet or host service command | open |
| host.storage | Inspect disk use, review cleanup results, reclaim database space and configure retention. | W D M | week | Storage sheet and confirmation | open |
| host.debug | Inspect connection, trace, resource, process or crash diagnostics and copy a diagnostic report. | W D M | rare | Diagnostics sheet and c | open |
| host.process | Signal an eligible process from diagnostics after checking the target. | W D M | rare | Process Actions and confirmation sheet | open |
| host.telemetry | Set telemetry collection and test your trace or metrics destination. | W D M | rare | Telemetry settings sheet | open |
| host.licenses | Find app and server versions, support resources and third-party licenses. | W D M | rare | Ctrl+K About and Licenses | open |
| host.wrapped | Browse your yearly activity summary and share the result. | W D M | rare | Ctrl+K Year summary and browser share view | open |
