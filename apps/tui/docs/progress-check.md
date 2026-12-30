# Terminal client acceptance evidence

Client source `9c22715539e`. Runtime build label `0.2.1+05662460eb.changed` refers to the test box's upstream checkout plus the archived client source. Server 0.1.18, private test fixtures, tmux. Each recorded action used 80x24 unless noted. “Works” records the exercised path. Final checklist state belongs to the lead.

## 1. Core loop

Core layout samples used 120x40 and an 80x24 run with `T3_TUI_ASCII=1` and `T3_TUI_COLORS=none`. At 120 columns the title truncated the project and kept the thread and attention count readable. ASCII retained state words, while the Japanese title became question marks.

| ID | Result | Action and limits |
| --- | --- | --- |
| core.connect | works | Launched from /tmp with the sandbox T3 home, attached locally, stopped and restarted the owned server, watched the open client reconnect, then quit. |
| core.pair | works | Fresh settings and an empty local home, Connect → Pair → one-use link for port 7670. Quit and reopened without a link. |
| core.offline | works | Stopped the owned host with Nightly backup open. Existing answer and draft remained readable and the box accepted new text. Reconnected and left with Esc. |
| core.scan | works | Read mixed-project flat rows with age and states. Enter and Esc returned to the list. Checked 120x40 and ASCII fallback. |
| core.switch | works | Opened a thread from the list, opened another via Ctrl+K, and used Ctrl+K Enter to return. Esc got back to the list. |
| core.navigate | no | After visiting threads, Ctrl+K searches for Go back, Go forward and Previous view had zero matches. Number search returned conversation text, with no numbered thread jump. Esc returned to the list. |
| core.attention | works | Ctrl+G opened a waiting request from the list and the attention count decreased on opening it. Esc twice went back. |
| core.read | works | Nightly backup showed New since you left on return after offline delivery. On a streaming thread, g held the visible prompt while the hidden-line count grew, and G returned to the live end. |
| core.history | partly | PgUp, n/p and g/G reached older and latest prompts. No proof of pulling in an older server page of turns. Esc returned to the list. |
| core.worklog | partly | Expanded a completed turn and saw a folded command with time and duration. Enter collapsed and Esc returned. Failing command output and thinking expansion still need proof. |
| core.copy | works | c copied “The command printed one JSON line.” from the answer. Verified exact text with the isolated tmux paste buffer and left with Esc. |
| core.focus | works | Esc moved box → reading, Ctrl+O opened a sheet, Esc closed it and Tab returned to the same multiline text. Esc twice returned to the list. |
| core.draft | works | Typed two lines with Ctrl+J, left and reentered, then quit and relaunched. Both lines restored. |
| core.format | partly | Typed a Markdown heading and list. Ctrl+Z changed “first item” to “first” and Ctrl+Y restored it. Plain-text clipboard paste and explicit formatting commands still need proof. |
| core.start | works | Ctrl+N from Nightly backup inherited homelab, current checkout, Command output model and Supervised permission. Enter opened the new thread and its reply. Esc returned. |
| core.send | works | Enter offline produced “not sent yet”. Restarted the host and saw the unique marker exactly once with its timestamp and response. Esc left. |
| core.steer | partly | Ctrl+S put a new prompt into the active Long stream conversation immediately, with the older queued one still waiting. Provider fallback to another mode still needs proof. |
| core.queue | works | Enter during Long stream left a visibly queued prompt. Ctrl+R later resumed the held prompt. Esc left the conversation. |
| core.stop | partly | First Ctrl+C said “Stop this turn?”. Second stopped it and held one queued message. Ctrl+R resumed it. The confirmation does not name the thread. |
| core.approve | works | Replay's three approvals: Enter with no choice did nothing, y allowed one, n declined one, a then Enter allowed the session. The sheet closed and replay finished. |
| core.answer | partly | Pressed 2 on an existing Replay question and saw UI flexibility recorded. Tab and typed words from its question sheet only queued a chat message. Multiple-choice and free-form answers still need proof. |
| core.dismiss | no | Pending Replay question, Ctrl+K “dismiss” only returned the current thread. Question sheet offered answer, write instead, stop and read. Esc returned to reading with the question still pending. |
| core.model | partly | Ctrl+O selected Long stream and a new thread ran that fixture. The committed model persisted on an existing thread after return. No reasoning-effort mutation verified with this provider. |
| core.mode | partly | Ctrl+O set Plan and the status showed it after return. Selected Supervised, the already active permission. No separate permission change verified. |
| core.settle | works | Settled a thread, Ctrl+Z restored it, snoozed an hour, found it via Ctrl+K, and z woke it. Opened the settled fold and s reopened another thread. |
| core.quit | works | Ctrl+Q exited and a multiline draft returned on launch. Later quit and relaunched in 80x24 ASCII while Long stream still ran on the server. |

## 2. Diffs

Real fixture repository for Git changes and review context. Built-in `--fake` for preseeded checkpoint and commit views. Captured diff at 200x50, 60x15 with split requested, and 80x24 ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| diff.turn | works | On simulated Golden score, selected its Changed-files row and entered Turn changes. Returned, used Ctrl+D → o → Everything it changed and saw Thread changes. Esc returned to the thread in both cases. |
| diff.compare | works | Opened three local changes and chose o → Against another branch → compare-fixture. The comparison showed 54 added lines against the selected branch. Esc returned. |
| diff.repository | works | Added a second repository to the scoreboard project. In Ctrl+D → o selected added-folder Uncommitted and saw its distinct extra.txt change. Esc returned to the thread. |
| diff.commits | works | Selected a sample commit in the demo. Retested live after configuring a tracked remote branch, then selected Fixture local ahead in the source picker and inspected the patch. Esc returned to the thread. |
| diff.navigate | works | n/p moved the marked file between README.md and more.txt. Enter on the leading ellipsis in more.txt expanded context starting at line 1. Esc exited. |
| diff.find | works | Ctrl+F “fixture” found two changes, Enter advanced to the second. Esc closed find, then Esc closed the diff. |
| diff.comment | works | i on src/m2.ts line 5, wrote a comment and returned. The box showed the comment context and Enter delivered the path, line and comment in the user message. |
| diff.copy | works | c copied the changed line. Actions → Copy path and Copy the patch of this file copied the exact path and Git patch to the isolated tmux buffer. Esc returned. |
| diff.presentation | works | Actions → How changes are shown cycled split, expansion, whitespace and blue/orange. Saw split and stacked renderings, and readable +/- marks without colour. Esc closed settings and the diff. |

## 3. Files

Real scoreboard fixture. File reader sampled at 120x40 and 80x24 ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| file.tree | works | Ctrl+P filtered into src/ and opened m2.ts. Returned, selected Show 1 that Git ignores, and saw the ignored entry. Esc returned to the thread. |
| file.read | works | Sent a test prompt with a Markdown file citation. Selected it and used Actions → Open the file named here. Reader marked src/m2.ts line 5 and Esc returned to the citation. |
| file.edit | works | e forwarded README.md to Nano. Saved and exited, then verified the edit was written to the real host fixture. Esc returned to the conversation. |
| file.conflict | works | Edited the first line in Nano while a separate shell appended to the host file. Saw the conflict, opened the host diff, returned, selected Both and verified both edits in the host file. |
| file.comment | works | i on README.md line 2 added an inline comment. Esc returned to the conversation box with the comment chip. |
| file.copy | works | Copied relative path, full path, path and line, and full file from the reader. Verified them in the isolated tmux buffer. Esc returned. |
| file.editor | not testable here | Actions → Open in editor reported no editor on the server. No supported host GUI editor was available to choose and remember. The local Nano edit path was exercised separately. |
| file.keep | works | Save a copy → isolated destination, verified byte-for-byte match with cmp. Esc returned. |
| file.docs | partly | Opened formatted Markdown and CSV and closed both readers. Office, PDF and EPUB viewing still need proof. |
| file.media | partly | Opened an SVG as XML, pressed b and got “No browser here, link copied.” Rendering the media through the viewer handoff still needs proof. |
| file.archive | works | Enter opened a disposable encrypted ZIP password sheet, opened its text entry with the fixture password, then Esc returned from entry to archive list, archive summary and thread. |
| file.views | works | Reopened m2.ts at line 5. Opened README.md while m2.ts was still in reach and Esc returned to m2.ts at line 5. Esc returned to the thread. |

## 4. Git, pull requests and issues

Git writes targeted only the disposable scoreboard checkout and its local bare remote. Forge mutations targeted only the local fake host at bench.test. PR and issue pages sampled at 120x40 and 80x24 ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| git.status | works | Ctrl+D showed main, nine changed files, ahead one and behind one. Cross-checked the disposable checkout and returned with Esc. |
| git.branch | works | Listed local and remote refs, created progress-check-branch and switched to origin/peer-branch, then back to main. Verified each ref on disk. A working thread initially blocked switching with its name and a reason. |
| git.sync | works | Pushed an ahead commit to the local bare remote and verified its SHA there. Made a peer commit, selected Pull and verified the pulled file. Esc exited. |
| git.commit | partly | v excluded .gitignore and the form committed the other eight files under a typed message. Verified the excluded file stayed untracked. Generated messages and hook approval still need proof. |
| git.init | works | On an empty fixture, Ctrl+D → Actions → Make it a repository; Git confirmed it was initialized. Esc returned. |
| forge.account | not testable here | Fake GitHub had a preconfigured account and token. No real forge account or browser sign-in was available for switching or token lifecycle. |
| forge.tracker | not testable here | Fake GitHub preconnected its tracker. No separate issue-tracker account or browser sign-in was available for connecting and binding one. |
| pr.list | partly | Browsed five PRs and saved and reloaded a named view. Typing a specific title left 5 of 5 rows visible, and sort changes still need proof. |
| pr.detail | partly | Opened #1 and read description, base/head and author, reviewer, eight-commit summary, files and discussion. Expanded commit details and a populated stack still need proof. |
| pr.checks | partly | Read running and passed states. b on the test check copied the correct fake run URL. Opening full logs or artifacts still needs proof. |
| pr.create | partly | Opened Create pull request on a local branch with commits and selected T3-generated title/text. It failed at push against the read-only forge Git endpoint. Base, draft, editable content and successful creation still need proof. |
| pr.metadata | works | Renamed #1, changed its description, added timer label and reviewer jo, marked draft then ready. Verified rendered changes and returned with Esc. |
| pr.link | works | Work on it in a new thread opened a linked thread; returning to #1 showed that thread. Copied the exact fake PR URL and unlinked with Ctrl+K. |
| pr.watch | partly | On a linked #1, enabled and disabled watching with visible feedback. A check transition causing an actual thread continuation still needs proof. |
| pr.review-files | works | Ctrl+D on #1 opened 40 files. v marked files viewed, navigated back with p and used v to mark one unviewed. Esc returned to the PR. |
| pr.review-guide | no | On #1, Actions search for review guide had no matches. Esc returned to the details. |
| pr.review-submit | works | i drafted an inline comment on src/module2.ts line 2. Submit review → Comment cleared the draft and the submitted comment appeared at that line in the PR discussion. Esc returned. |
| pr.discuss | partly | Posted, edited and reacted to a top-level comment, then resolved an inline discussion. Replying to and reopening the inline discussion still need proof. |
| pr.ask | partly | Ask an agent → existing thread opened its draft with the exact PR URL. Preserving an exact selected diff line in the prompt still needs proof. |
| pr.merge | works | Closed and reopened #1 on the fake forge. Merge named main and the selected squash method, then reported merged. Reopened details in the Merged view. |
| issue.list | works | Issues → Open listed #12 and #19. Opened #12 and read its discussion. Changed to Closed view after closing it and saw it there. Esc returned. |
| issue.manage | partly | Created a fixture issue with title and body, then assigned, relabeled, renamed, changed body and closed #12. Creating with a selected template still needs proof. |
| issue.discuss | partly | Posted a comment on #12 and saw it in discussion. Thumbs up failed with “GitHub could not find the requested issue” against the fake host. |
| issue.thread | works | Linked #12 to a fixture thread and saw the thread line, started work from the project folder, and unlinked the created work thread. On #102, Ask an agent → triage opened a new “Look into issue” thread. |
| issue.workflows | partly | Read a linked thread on #12, but the fixture supplied no associated workflow run to open. |

## 5. Search

Sampled search at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| search.commands | works | Ctrl+K “files” showed Files and its Ctrl+P key. Enter opened the picker, Esc returned. |
| search.threads | partly | Found a title and opened a reply match from a different thread with conversation find prefilled. The result order against desktop still needs proof. |
| search.recent | works | Opened Recent searches, replayed “open fixture”, then selected Clear recent searches and saw Cleared. Esc returned to the conversation. |
| search.thread | works | Ctrl+F found two conversation matches. Enter and Up moved between them, Tab read the match and Esc returned to threads. |
| search.filter | partly | f narrowed the flat list to two scoreboard threads, then to one Awaiting Input thread. Esc cleared the filter. Host and tag filters still need proof. |
| search.files | works | Ctrl+P found m2.ts by name. Tab searched “return a” across five files. Enter marked m2.ts line 2. Esc left find and the reader. |
| search.settings | works | Palette searches opened Colours of changes in This terminal and Source control writer model in the host scope, with the exact settings marked. Esc returned. |
| search.models | partly | Ctrl+O “Replay” returned models across both Replay providers. Numeric jumps or a provider jump still need proof. |

## 6. New threads, projects and worktrees

Used live local projects and a clone from the local bench.test fixture. New thread, Projects and Worktrees sampled at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| new.workspace | works | Started in the current checkout, a new worktree from peer-branch, that existing worktree and a No project scratch folder. Checked the inherited branch contents on disk and returned with Esc. |
| new.on-branch | works | Ctrl+K New thread on t3/4650be09 picked the same existing worktree. Started the thread and verified it appeared against that worktree. |
| new.background | works | Ctrl+S from the new thread box started Fixture background work and left the box empty for the next prompt. Esc returned to the source. |
| new.multimodel | works | In the new-thread box selected Replay Command output and Multi turn, then sent once. Saw two threads and separate worktrees. Reopened the original conversation. |
| project.add | works | Added an existing Git folder and created a distinct project in a new directory. Both appeared in Projects. Esc returned. |
| project.clone | works | Cloned the fake forge repository and saw Connecting and then Cloned. Retried a nonexistent fixture clone with Ctrl+R and exited back to a thread with its unsent draft intact. |
| project.organize | works | Renamed and pinned a fixture, archived and restored it with undo, and reordered judo-club-site upward with Shift+Up. Esc returned. |
| project.remove | works | Declined, then removed an empty fixture. On a project with one thread the form named the deletion and offered archive instead; selected archive and kept the thread. |
| project.folders | works | Repositories of scoreboard → Add a folder → selected an external Git repo. The repo appeared as added and its distinct change opened from the diff source picker. Esc returned. |
| project.fromthread | works | Started a scratch thread, converted its workspace into Fixture converted scratch and saw the current conversation associated with the new project. Esc returned. |
| project.open | works | Projects → Project settings from the marked row opened that project's settings. Esc returned to the same project. |
| worktree.move | works | Moved the finished fixture thread from its worktree to current checkout main and back to the existing worktree. The Worktrees page displayed the path and its associated threads. |
| worktree.setup | partly | Saw setup progress; declined a fixture layout command and kept the draft, then approved it on retry and verified the worktree existed. Still need proof of cancelling an active setup and confirmation that the configured setup script ran, as its marker was absent. |
| worktree.clean | works | x on a worktree used by a thread explained why it stayed. x on a clean unused fixture removed its directory and kept the branch. Esc returned. |

## 7. Checkpoints

Used live local and dedicated-worktree threads. Rewind picker and confirmation sampled at 60x15 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| checkpoint.edit | works | e on a prior prompt replaced it and resent. Chose keep files on a shared checkout and restore files in a dedicated worktree. Observed the revised prompt start a turn and left with Esc. |
| checkpoint.rewind | works | Rewind conversation → second message. Shared checkout kept a fixture marker. Dedicated worktree offered restore and removed a marker appended after the checkpoint, with the old prompt returned to the box. |
| checkpoint.fork | works | Fork from here on the marked prompt opened a separate fork showing copied history and a parent link. Opened the original and confirmed its conversation was still present. |
| checkpoint.merge-back | works | Merge back was disabled until the fork completed a new turn. Then it returned to the parent with the unsent draft intact, and sending the draft showed Merge-back context. Esc returned to the list. |

## 8. Terminals

Live PTYs in empty-init. Terminal page and list sampled at 120x40 with ASCII/no-colour. After relaunch and reattachment, one historical wrapped prompt line rendered as `izester]:~/check-fixtures/empty-init...`; the remaining history and detach hint were readable. One app session exited after showing Terminal cleared. Relaunch attached to the same PTY and clear succeeded on retry, so the cause of the exit is unknown.

| ID | Result | Action and limits |
| --- | --- | --- |
| terminal.attach | partly | Ctrl+T opened a shell in the fixture workspace; detached, reattached through Terminals, started a second shell and switched both ways. Naming a terminal explicitly still needs proof. |
| terminal.layout | works | Viewed two shells via n/p, resized a full-width shell, then Ctrl+T and Esc hid it and restored the conversation. |
| terminal.keys | works | Ran stty and saw 21x80 then 37x120, used Ctrl+C to stop the fixture sleep, and pasted a shell command via tmux paste and got the expected output. Ctrl+T detached. |
| terminal.output | works | PgUp scrolled printed rows, c copied exactly row 19 and b on a found URL produced the exact SSH clipboard fallback link. Esc returned to the thread. |
| terminal.close | works | Clear emptied the PTY view. Ctrl+T and Esc left shells alive. x on a running sleep asked first; n kept it, and y on retry closed it and returned to the remaining shell. |
| terminal.script | partly | Run Test opened a scripted shell in the built-in demo. The real fixture's named t3.json action was absent from the palette, leaving actual execution and the running-command thread indicator unverified. |
| terminal.defaults | no | Ctrl+K scrollback returned zero results and terminal settings returned only the project settings search match. No shell, work directory, scrollback or confirmation setter found. Esc returned. |

### Clear Terminal follow-up

Rebuilt committed client `ca0535bd2ef` after syncing the upstream base. On 2026-12-30 from 10:02:27 through 10:03:33 Europe/Berlin, ten separate launches each attached to a live fixture PTY, printed a unique marker, detached keys, ran Clear Terminal, reattached and printed a second marker, returned to the conversation and explicitly quit. All ten exited with status 0 after Ctrl+Q. No `ended.txt` or `last-crash.txt` appeared in the test state folder. The older uninstrumented disappearance was between terminal use after 09:57 and the 09:59 fixture script test, with no kernel OOM kill near that window. The cause remains unconfirmed. Subsequent slices use `ca0535bd2ef`.

## 9. Attachments and images

Used `ca0535bd2ef` after the rebuild. Sampled the composer and attachment chip at 120x40 with ASCII/no-colour. Clipboard PNG tested in an isolated 80x24 xterm under Xvfb.

| ID | Result | Action and limits |
| --- | --- | --- |
| attach.add | partly | Attach file added a local text chip, and selecting and deleting the chip removed it. A 51 MB fixture was refused with a size error. Still need proof of retrying a failed eligible upload with visible progress. |
| attach.paste | works | Populated an isolated X clipboard with PNG bytes. Ctrl+K Paste an image created clipboard.png in the real thread draft. A separate 20,820-character paste appeared as one compact Text chip. Exited with the draft retained and removed the test chips afterward. |
| attach.folder | works | Attach file → folder → Mention without uploading put the exact folder path into the box. Sending showed it as text without an attachment. Esc returned. |
| attach.resize | no | Ctrl+K Attachment image size returned no matches. Esc returned to the draft, with no dimensions setting found. |
| attach.offline | works | Attached PNG while disconnected and sent later. Quit, moved the source file away, and reopened while still disconnected. The queued attachment survived and after restart delivered once; the downloaded copy matched the original bytes. |
| attach.reference | partly | Inserted file, project, thread, model and PR suggestions, and opened the sent file reference from conversation to the reader. Project insertion exposed raw environment/project IDs. Reopening the other reference types still needs proof. |
| attach.context | works | i on selected PTY output added a context row to the draft. Earlier live diff review attached a line comment and sent the exact path and line to the agent. |
| attach.question | partly | In the interactive demo, Tab on a free-text question attached a file to its custom answer and advanced after submission. Live question attachment transfer still needs proof. |
| attach.view | partly | Opened a sent image via the SSH link-copy fallback and saved it byte-for-byte from conversation. Inline image rendering, unlocking an attachment and a video save still need proof. |
| attach.share | partly | Pasting a path from tmux inserted a local image, and a PNG provided by another X client entered the draft through the clipboard. Mobile share-sheet launch needs a phone. |

The newer build also exposes x to dismiss on the live fixed-choice question. It dismissed without sending the queued chat or an attached draft. On the built-in free-text/multiple-selection question, a typed custom answer and a choice were accepted. These observations supplement the initial core-loop run.

## 10. Queue and subagents

Used live Replay and harmless synthetic request content. Subagents and the running conversation sampled at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| queue.edit | works | e edited the queued text and added attachment.txt. Enter saved it and returned to the original unsent draft. Later resumed the queue and saw the edited prompt with its file. |
| queue.order | works | Shift+Up moved the second queued line before the first. x removed it and Ctrl+Z stashed it because an unsent draft was still present. No turn started from undo. |
| queue.now | works | Enter on a marked queued prompt immediately changed it from queued to a timestamped turn. Ctrl+S from an empty box also reported Sent now on a separate queued prompt. |
| queue.resume | works | Stopped the active turn with its attached follow-up queued. Paused appeared with one queued message. Ctrl+R resumed and the follow-up with the file became a timestamped turn. |
| queue.recover | partly | Ctrl+R on a fresh Replay failure sent the prompt again. The fixture failed again with the same provider error. Successful recovery and switching to an eligible model after rate limiting still need proof. |
| queue.plan | works | Plan Ready showed the full fixture plan. Tab let me send a revision, 1 implemented in the same thread, and 2 opened a new implementation thread with the plan. Esc returned. |
| queue.goal | not testable here | Replay reports that it does not know /goal. No authenticated goal-capable provider was available for set/pause/resume/clear. |
| subagent.watch | works | Opened Subagents in a Replay parent, entered Watch the restore and saw its conversation. Esc twice returned to the parent and its other child's pending approval. |
| subagent.stop | works | Opened the parent's turn, marked each replay child and used x → y on the named confirmation. Watch the restore changed to stopped while the other was still working. Stopping the second also appeared in the list. |
| subagent.side | works | Ctrl+K Side chat, sent a separate fixture question and saw its response. Esc twice returned to the original chat and history. |
| composer.recall | works | Up restored the previous prompt. Ctrl+S stashed a new draft and Ctrl+S → Enter restored it. Quote in your message added the selected source answer as a quote chip. |
| composer.suggest | works | Replay suggested Commit it. Right took it as editable text; after a new suggestion, Backspace dismissed it without sending. |
| composer.commands | partly | /compact ran the Replay command and showed Context compacted. Skill invocation and expansion still need proof. |
| composer.context | partly | /compact produced Context compacted and /clear opened a new thread with the previous one retained. Restarting a provider session in the existing thread still needs proof. |
| composer.secret | works | Responded to one-field and username/token requests with disposable strings. Secret fields showed bullets and the finished conversation showed only that they were saved privately. Esc left. |
| composer.feedback | not testable here | Replay has no feedback request fixture and sending actual provider feedback would contact an external service. No authorized test feedback endpoint was available. |
