# Terminal client acceptance evidence

Client source `9c22715539e`. Rows that name a commit were tried again on a test server with a build of that commit or one shortly before it. Runtime build label `0.2.1+05662460eb.changed` refers to the test box's upstream checkout plus the archived client source. Server 0.1.18, private test fixtures, tmux. Each recorded action used 80x24 unless noted. “Works” records the exercised path. Final checklist state belongs to the lead.

## 1. Core loop

Core layout samples used 120x40 and an 80x24 run with `T3_TUI_ASCII=1` and `T3_TUI_COLORS=none`. At 120 columns the title truncated the project and kept the thread and attention count readable. ASCII retained state words, while the Japanese title became question marks.

| ID | Result | Action and limits |
| --- | --- | --- |
| core.connect | works | Launched from /tmp with the sandbox T3 home, attached locally, stopped and restarted the owned server, watched the open client reconnect, then quit. |
| core.pair | works | Fresh settings and an empty local home, Connect → Pair → one-use link for port 7670. Quit and reopened without a link. |
| core.offline | works | Stopped the owned host with Nightly backup open. Existing answer and draft remained readable and the box accepted new text. Reconnected and left with Esc. |
| core.scan | works | Read mixed-project flat rows with age and states. Enter and Esc returned to the list. Checked 120x40 and ASCII fallback. |
| core.switch | works | Opened a thread from the list, opened another via Ctrl+K, and used Ctrl+K Enter to return. Esc got back to the list. |
| core.navigate | works | Alt+← and Alt+→ go back and forward also from an empty box; with text in it they go from word to word. “Go back” and “Go forward” in ^K work everywhere. “Go to thread 1” to 9 have no key by themselves: with F6 for the third one, that key opened the third thread of the list, and with a filter that finds nothing it said so. |
| core.attention | works | Ctrl+G opened a waiting request from the list and the attention count decreased on opening it. Esc twice went back. |
| core.read | works | Nightly backup showed New since you left on return after offline delivery. On a streaming thread, g held the visible prompt while the hidden-line count grew, and G returned to the live end. |
| core.history | works | 317700b321: g went to the first message of 333 finished turns with one press, nine pages in 2.6 s. Any key stops it. PgUp, n/p and G reached older and the latest prompts. |
| core.worklog | works | 82c5bebbfc: “a” opened a turn with a thought and a command, each with its time. A failed command stood open with its output, and the provider's error with what it said below it. |
| core.copy | works | c copied “The command printed one JSON line.” from the answer. Verified exact text with the isolated tmux paste buffer and left with Esc. |
| core.focus | works | Esc moved box → reading, Ctrl+O opened a sheet, Esc closed it and Tab returned to the same multiline text. Esc twice returned to the list. |
| core.draft | works | Typed two lines with Ctrl+J, left and reentered, then quit and relaunched. Both lines restored. |
| core.format | works | 82c5bebbfc: a pasted heading, list and block of code stood in the box as written, and drawn as such once sent. ^Z and ^Y worked before. There are no commands that write Markdown for somebody; it is typed. |
| core.start | works | Ctrl+N from Nightly backup inherited homelab, current checkout, Command output model and Supervised permission. Enter opened the new thread and its reply. Esc returned. |
| core.send | works | Enter offline produced “not sent yet”. Restarted the host and saw the unique marker exactly once with its timestamp and response. Esc left. |
| core.steer | works | 64052b49e1: Ctrl+S put a new prompt into a running turn, with the older queued one still waiting. With an agent that T3 neither steers nor restarts, Ctrl+S said that it takes nothing while it works, Enter queued, and a queued message was not offered as “send now”. eadb4d84af with a real Codex: a word sent with Ctrl+S during its command was in the answer. |
| core.queue | works | Enter during Long stream left a visibly queued prompt. Ctrl+R later resumed the held prompt. Esc left the conversation. |
| core.stop | works | 82c5bebbfc: ^C asked “Stop this turn?”, the second one stopped it, a queued message waited and ^R went on. The question does not repeat the title of the thread, which stands in the first row. |
| core.approve | works | Replay's three approvals: Enter with no choice did nothing, y allowed one, n declined one, a then Enter allowed the session. The sheet closed and replay finished. c51d8912fe with a real Claude: a tool of an MCP server was asked for as “Use this tool?” with its name and its input, and y typed into the box and Enter ran it. For a command, a typed into the box said “Enter answers: Allow for this session”, Enter did so, no “a” was sent, and the next command was not asked for. With a real Codex a and Enter allowed a tool of T3 for the session. |
| core.answer | works | 8d8c73961e: A form of three questions: typed words, two of three choices, one choice. All three reached the agent as they were given. x said that this question needs an answer. A question that may be dismissed while the agent works was not tried. eadb4d84af with a real Claude: of three questions one got typed words, one was left out and one was chosen, and it repeated them so. c51d8912fe with a real Claude: Enter in the empty box did nothing where an answer is needed, and no hint offered it. Where none may be chosen the page said that Enter alone means none; that was read, not pressed. “2 Sachen”, typed slowly, stayed in the box as words. 2 and Enter chose the second, 1 and 3 ticked two, and it repeated both answers. |
| core.dismiss | works | 755df0bc4c, 80x24, also ASCII without colours: x dismissed a question that a restart had left. A question the agent waits for cannot be dismissed, ^K says so with what helps. One that could be dismissed while the agent works was not there. |
| core.model | works | 8d8c73961e: ^O, “high” set the effort. The server recorded it with the next turn, and the stand-in for Codex said it back. The model itself was tried in 22 cases with a queue, offline and after a restart. |
| core.mode | works | 8d8c73961e: ^O set Plan and /build left it. Full access was set and the server recorded it. |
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
| file.docs | works | 81e2be53b1b: real files of python-docx, openpyxl, python-pptx, ebooklib and odfpy were read with their headings, lists, tables, slides and chapters. The words of a PDF come from `pdftotext` of this computer. Without it, or for the pages themselves, `b` opens the browser. A damaged file says so. |
| file.media | works | 81e2be53b1b: in kitty a PNG and a JPEG stood on the page. Others than PNG are converted by `ffmpeg` of this computer. Films and sound have no place in a terminal: `b` opens them in the browser, or copies the link where there is none. |
| file.archive | works | Enter opened a disposable encrypted ZIP password sheet, opened its text entry with the fixture password, then Esc returned from entry to archive list, archive summary and thread. |
| file.views | works | Reopened m2.ts at line 5. Opened README.md while m2.ts was still in reach and Esc returned to m2.ts at line 5. Esc returned to the thread. |

## 4. Git, pull requests and issues

Git writes targeted only the disposable scoreboard checkout and its local bare remote. Forge mutations targeted only the local fake host at bench.test. PR and issue pages sampled at 120x40 and 80x24 ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| git.status | works | Ctrl+D showed main, nine changed files, ahead one and behind one. Cross-checked the disposable checkout and returned with Esc. |
| git.branch | works | Listed local and remote refs, created progress-check-branch and switched to origin/peer-branch, then back to main. Verified each ref on disk. A working thread initially blocked switching with its name and a reason. |
| git.sync | works | Pushed an ahead commit to the local bare remote and verified its SHA there. Made a peer commit, selected Pull and verified the pulled file. Esc exited. |
| git.commit | works | A typed message and an excluded file as before. With pull requests #1, #4 and #6 on GitHub: a generated message, and a hook that refused, shown with what the hook said. A stand-in for Codex wrote the texts. |
| git.init | works | On an empty fixture, Ctrl+D → Actions → Make it a repository. Git confirmed it was initialized. Esc returned. |
| forge.account | not testable here | Fake GitHub had a preconfigured account and token. No real forge account or browser sign-in was available for switching or token lifecycle. |
| forge.tracker | not testable here | Fake GitHub preconnected its tracker. No separate issue-tracker account or browser sign-in was available for connecting and binding one. |
| pr.list | works | On GitHub with #11 to #13: a word, a part of a word (`lim`), `is:draft`, oldest first and back. The fake host ignores words, which is why it left 5 of 5. Saved view as before. |
| pr.detail | works | On GitHub #1 to #18: description, base and head, checks, commits and the changes of one commit, discussion. #18 on top of #17, linked on GitHub as a stack, shows both layers. |
| pr.checks | partly | On GitHub #12: running, then failed, without a key. On #14, a check of GitHub Actions that failed: b goes to exactly the page of that job with its log. T3 gives logs only to agents, and one that is asked about a check gets that address. Artifacts show in tests only: the installed server is too old for them. |
| pr.create | partly | On GitHub: #1, #4, #6 and #11 with generated texts. #2 in own words: the address of the page was right, the last step was done with `gh` instead of its button. Title and text can be changed and it can become a draft afterwards. T3 takes no base and no draft when it creates one, so another base is chosen on the page of the forge. |
| pr.metadata | works | Renamed #1, changed its description, added timer label and reviewer jo, marked draft then ready. Verified rendered changes and returned with Esc. |
| pr.link | works | Work on it in a new thread opened a linked thread. Returning to #1 showed that thread. Copied the exact fake PR URL and unlinked with Ctrl+K. |
| pr.watch | works | On GitHub #12, linked and watched: a check went from running to failed, and the thread went on by itself with “#12: checks failed”. |
| pr.review-files | works | Ctrl+D on #1 opened 40 files. v marked files viewed, navigated back with p and used v to mark one unviewed. Esc returned to the PR. |
| pr.review-guide | works | 755df0bc4c, 80x24, also ASCII without colours: on a stand-in for GitHub with a stand-in for `codex`: written after a question, followed stop by stop, by file and back, and still there after a restart. When writing fails nothing says so: the reason only stands dim and cut in m. Notes of a guide on lines were not seen. eadb4d84af: GPT-6-Luna wrote one for a pull request on GitHub in less than two minutes, with one stop, two places and the files below. |
| pr.review-submit | works | i drafted an inline comment on src/module2.ts line 2. Submit review → Comment cleared the draft and the submitted comment appeared at that line in the PR discussion. Esc returned. |
| pr.discuss | works | On GitHub #1: comment, reply, edit, reaction and resolve. On #11: resolve, open again and ^Z. |
| pr.ask | works | From a line of the changes: the message has the file, “removed line 2” and that line. A question of a review guide goes along word for word. |
| pr.merge | works | Closed and reopened #1 on the fake forge. Merge named main and the selected squash method, then reported merged. Reopened details in the Merged view. On GitHub, #18 of the stack #17, #18: the question named both, and both were merged. |
| issue.list | works | Issues → Open listed #12 and #19. Opened #12 and read its discussion. Changed to Closed view after closing it and saw it there. Esc returned. |
| issue.manage | works | As before, and on GitHub #10 out of a template with its title, text and label. |
| issue.discuss | works | On GitHub #16: a comment, 👍 on the issue and taken back, 🚀 on the comment. Each checked there. |
| issue.thread | works | Linked #12 to a fixture thread and saw the thread line, started work from the project folder, and unlinked the created work thread. On #102, Ask an agent → triage opened a new “Look into issue” thread. |
| issue.workflows | works | On the fake host with a real run of a real server: the run about #12 and the one about pull request #1 stand on their pages with their question, and Enter opens them. |

## 5. Search

Sampled search at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| search.commands | works | Ctrl+K “files” showed Files and its Ctrl+P key. Enter opened the picker, Esc returned. |
| search.threads | works | 6d921993048: titles and replies are found, a reply opens at its place with find filled in. The order is not a copy: titles, messages and commands go through the functions of the desktop app (`scoreThreadSearch`, `rankSearchGroups` in packages/shared). One difference is on purpose: a command that only names a thread or its branch stands behind the threads. |
| search.recent | works | Opened Recent searches, replayed “open fixture”, then selected Clear recent searches and saw Cleared. Esc returned to the conversation. |
| search.thread | works | Ctrl+F found two conversation matches. Enter and Up moved between them, Tab read the match and Esc returned to threads. |
| search.filter | works | e98620726fb: `f` narrowed the list by project, state, machine and `#tag`. A new `/` or `f` marks the old word, so typing replaces it. Enter opens the first thread that is found. Esc clears. |
| search.files | works | Ctrl+P found m2.ts by name. Tab searched “return a” across five files. Enter marked m2.ts line 2. Esc left find and the reader. |
| search.settings | works | Palette searches opened Colours of changes in This terminal and Source control writer model in the host scope, with the exact settings marked. Esc returned. |
| search.models | works | 6d921993048: in ^O the name of an agent lists its models, further words narrow them, and Claude, not signed in, stood there dim with the reason. A model is chosen by its name; there are no numbers for the first nine, because digits are text in that line. |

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
| project.remove | works | Declined, then removed an empty fixture. On a project with one thread the form named the deletion and offered archive instead. Selected archive and kept the thread. |
| project.folders | works | Repositories of scoreboard → Add a folder → selected an external Git repo. The repo appeared as added and its distinct change opened from the diff source picker. Esc returned. |
| project.fromthread | works | Started a scratch thread, converted its workspace into Fixture converted scratch and saw the current conversation associated with the new project. Esc returned. |
| project.open | works | Projects → Project settings from the marked row opened that project's settings. Esc returned to the same project. |
| worktree.move | works | Moved the finished fixture thread from its worktree to current checkout main and back to the existing worktree. The Worktrees page displayed the path and its associated threads. |
| worktree.setup | works | 6d921993048: a script `sleep 20; touch setup-ran.txt` for new worktrees was written in “Project scripts”. The stages counted, and its file was in the worktree afterwards. With “The agent waits”, `^C` twice cancelled the setup and T3 removed the worktree; `^R` set it up again, and the agent began after the script. Without it the agent works at once and T3 cannot cancel the script any more: `^C` now says that it runs in a terminal of the thread, and `^C` in that terminal ended it. |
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

Live PTYs in empty-init. Terminal page and list sampled at 120x40 with ASCII/no-colour. After relaunch and reattachment, one historical wrapped prompt line rendered as `izester]:~/check-fixtures/empty-init...`. The remaining history and detach hint were readable. One app session exited after showing Terminal cleared. Relaunch attached to the same PTY and clear succeeded on retry, so the cause of the exit is unknown.

| ID | Result | Action and limits |
| --- | --- | --- |
| terminal.attach | works | Several shells of one thread in the list of terminals. Marked one, Enter opened exactly that one, with its process and variables as before. The list also closes one (24326181e5d), after a question (c73e081d4ac). |
| terminal.layout | works | Viewed two shells via n/p, resized a full-width shell, then Ctrl+T and Esc hid it and restored the conversation. |
| terminal.keys | works | Ran stty and saw 21x80 then 37x120, used Ctrl+C to stop the fixture sleep, and pasted a shell command via tmux paste and got the expected output. Ctrl+T detached. A second Ctrl+T leaves the page. |
| terminal.output | works | PgUp scrolled printed rows, c copied exactly row 19 and b on a found URL produced the exact SSH clipboard fallback link. Esc returned to the thread. Without chosen rows `i` takes the last command with its output, known by its prompt or by the marks of the shell (OSC 133), otherwise what was in sight, such as `less`. It leads into the box: a command typed right after it did not run. |
| terminal.close | works | Clear emptied the PTY view. Ctrl+T and Esc left shells alive. x on a running sleep asked first. n kept it, and y on retry closed it and returned to the remaining shell. |
| terminal.script | works | A script in t3.json is an offer until somebody takes it over, that is T3's rule. Project scripts (ccf2e368d42) showed both offers whole, took them over without running anything, and ^K “Run Hallo” ran one in a terminal. A running command shows as `$` and “Running command” in the thread list, after up to a minute on a busy machine. |
| terminal.defaults | works | c73e081d4ac: shell and starting folder are settings of this client. With `sh` new shells began with it, the running one kept its process and variables, an unknown name fell back to the usual shell. A thread with a worktree began in the project folder when told to. Closing always asks. How much is kept is fixed at 5,000 lines by the server, see upstream.md. |

### Clear Terminal follow-up

Rebuilt committed client `ca0535bd2ef` after syncing the upstream base. On 2026-12-30 from 10:02:27 through 10:03:33 Europe/Berlin, ten separate launches each attached to a live fixture PTY, printed a unique marker, detached keys, ran Clear Terminal, reattached and printed a second marker, returned to the conversation and explicitly quit. All ten exited with status 0 after Ctrl+Q. No `ended.txt` or `last-crash.txt` appeared in the test state folder. The older uninstrumented disappearance was between terminal use after 09:57 and the 09:59 fixture script test, with no kernel OOM kill near that window. The cause remains unconfirmed. Subsequent slices use `ca0535bd2ef`.

## 9. Attachments and images

Used `ca0535bd2ef` after the rebuild. Sampled the composer and attachment chip at 120x40 with ASCII/no-colour. Clipboard PNG tested in an isolated 80x24 xterm under Xvfb.

| ID | Result | Action and limits |
| --- | --- | --- |
| attach.add | works | 321bb23bac: a picture attached while the machine was away went up by itself with its message once the machine was back. A chip can be selected and deleted, and a file of 51 MB was refused with a size error. An upload that T3 itself refuses was not tried. |
| attach.paste | works | Populated an isolated X clipboard with PNG bytes. Ctrl+K Paste an image created clipboard.png in the real thread draft. A separate 20,820-character paste appeared as one compact Text chip. Exited with the draft retained and removed the test chips afterward. |
| attach.folder | works | Attach file → folder → Mention without uploading put the exact folder path into the box. Sending showed it as text without an attachment. Esc returned. |
| attach.resize | works | 755df0bc4c, 80x24, also ASCII without colours: a picture of 4200x3000 arrived at T3 as 2000x1429, and whole after the setting was changed, also after a restart. |
| attach.offline | works | Attached PNG while disconnected and sent later. Quit, moved the source file away, and reopened while still disconnected. The queued attachment survived and after restart delivered once. The downloaded copy matched the original bytes. |
| attach.new-thread | works | 2026-12-31 in the built program with two test servers: a picture and a text file on the page for a new thread, kept over ^Q and kill -9, taken along to a project on the other machine, sent with the first message into the checkout and into a new worktree. With the machine away the message waited and arrived with its picture. Two models got one each. 101 files were refused, and text and files came back. |
| attach.reference | works | 82c5bebbfc: a thread, a project and a file went into one message as names. Enter on the sent message offered them, the thread and the file opened. A model and a pull request went in before. No reference to an issue was tried. |
| attach.context | works | i on selected PTY output added a context row to the draft. Earlier live diff review attached a line comment and sent the exact path and line to the agent. |
| attach.question | works | 82c5bebbfc: a picture pasted into the typed answer of a live question arrived at the agent with that answer, and stood in the conversation beside it. |
| attach.view | works | 57c61e5fb2 and the commit after it: in kitty Enter drew a sent PNG in its place and closed it again. A sent video was saved byte for byte with “Save the file”, and before that a picture. Where the terminal draws nothing, Enter copies the link or opens the viewer. An attachment with a password is opened in the web client, see abilities.md. Only a PNG was drawn. |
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
| queue.recover | works | 8d8c73961e: ^R after a failed turn sent the message again and that turn succeeded. Another model after a rate limit was not tried. |
| queue.plan | works | Plan Ready showed the full fixture plan. Tab let me send a revision, 1 implemented in the same thread, and 2 opened a new implementation thread with the plan. Esc returned. |
| queue.goal | works | 6a1704c377: With the stand-in for Codex in scripts/replay: set, pause, resume, clear and met, and ended by a block, a limit and a budget. ^C^C pauses it. eadb4d84af with a real Codex: set with the first message, paused, resumed and cleared from the sheet; Codex kept the same states. |
| subagent.watch | works | Opened Subagents in a Replay parent, entered Watch the restore and saw its conversation. Esc twice returned to the parent and its other child's pending approval. |
| subagent.stop | works | Opened the parent's turn, marked each replay child and used x → y on the named confirmation. Watch the restore changed to stopped while the other was still working. Stopping the second also appeared in the list. |
| subagent.side | works | Ctrl+K Side chat, sent a separate fixture question and saw its response. Esc twice returned to the original chat and history. |
| subagent.open-question | not proven | Two tries with a real Codex, no question was left open. The linked task must run on a model that has `request_user_input_async`: by Codex’s own list of 2026-12-30 these are gpt-6.2-sol, gpt-6.2-astra and gpt-6.3-astra. |
| composer.recall | works | Up restored the previous prompt. Ctrl+S stashed a new draft and Ctrl+S → Enter restored it. Quote in your message added the selected source answer as a quote chip. |
| composer.suggest | works | Replay suggested Commit it. Right took it as editable text. Backspace on a later suggestion dismissed it without sending. |
| composer.commands | works | 225ded13e6: /compact ran. $ and / offered a skill of the stand-in for Codex, Enter took it, and the message carried it. eadb4d84af with a real Claude: $ offered the skill of the project, and Claude got its instructions with the words behind it. |
| composer.context | works | 321bb23bac: /clear and a message began a second session of the agent in the same thread; what was said before stands above “The agent began anew here”. /compact produced Context compacted. |
| composer.secret | works | Responded to one-field and username/token requests with disposable strings. Secret fields showed bullets and the finished conversation showed only that they were saved privately. Esc left. |
| composer.feedback | not testable here | Replay has no feedback request fixture and sending actual provider feedback would contact an external service. No authorized test feedback endpoint was available. |

## 11. Settings and thread management

Used live disposable threads and the private host settings. Sampled Settings, scope selector, Archived threads and a directly opened thread at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| thread.rename | works | `r` renamed a fixture. “Regenerate title” gave a thread the title of a stand-in that speaks like OpenAI, and said how to get the old one back. No real service was asked. |
| thread.pin | works | Pinned two threads, Shift+Down moved the first under the second, and Unpin confirmed the selected one was no longer pinned. Esc returned to the list. |
| thread.group | works | Enabled Thread groups on the fixture host, grouped two selected threads, then ungrouped them. Added and removed a tag via Tags. Esc returned. |
| thread.group-edit | works | 517dee33032: on a test server a group was made, closed, renamed, given the colour teal, which T3 stored, and taken apart. `Shift+↑↓` on its heading moves it among the groups; with two groups that was seen with made-up data only. |
| thread.unread | works | u removed the Done indicator from an unread fixture. A second u restored it. Opened and returned with Esc. |
| thread.auto-settle | works | Never settle by itself showed the new per-thread rule and the inverse action to restore normal rules. The inverse action restored the host rule. |
| thread.archive | works | Archived two selected threads, brought one back from Archived threads, then on a separate pair archived and restored both with Ctrl+Z. |
| thread.select | works | v ticked two rows. Applied group and archive to the selection, and Esc cleared the selection. |
| thread.delete | works | x on a disposable archived thread named its title and warned the conversation was gone for good. y removed it and the archive became empty. Esc exited. |
| thread.reference | works | Copied a fixture link, ID, branch and workspace path, and verified each on the private tmux buffer. Esc returned. |
| thread.linked | works | The linked issue, the fork, a linked pull request and a subagent open from “Thread details”. The dev servers a thread started stand there too now: `python3 -m http.server` in its terminal appeared with port 8123, and Enter gave its address to the browser, or copied it where there is none. |
| thread.details | works | Opened details and inspected branch, model, workspace, link, ID, terminals, servers and linked rows. How full the context is stands there. There is no choice of what appears: the sheet opens only when asked for, and typing leaves the rows one wants. |
| thread.popout | works | Copied the launch command and opened the exact thread from its ID in a separate terminal session. Its conversation was immediately available. |
| settings.scope | works | Settings → o → terminal-action project. Changed inherited Start from remote and x restored host inheritance. Esc returned from the scoped page. |
| settings.keys | works | 755df0bc4c, 80x24, also ASCII without colours: F5 for the next thread that needs one worked, also after a restart, and x and ^Z went back. A key in use offers a swap, ^K and Alt are refused with the reason. |
| settings.layout | works | e98620726fb: width with + and -, w hides the list. The columns are ticked in one sheet: the model was added and stood in every row, also after a restart. |
| settings.order | works | e98620726fb: order by age, and `Shift+↓` then named the setting. Parts by project gave each project its heading. A tag was put on and hidden: its threads went into the fold “Hidden by tags 2”. |
| settings.theme | works | Light or dark, Nerd Font or plain symbols, stronger quiet text, and “Colours”: from the terminal, ours, or one of T3’s five themes. In gnome-terminal Ember was tried on while moving; Esc put the old ones back and Enter kept it. A theme gives the accent and the colours of Failed and Limited, never a background. The states were compared side by side on dark, light, Nordic and both Solarized grounds and without colours. Themes that a machine publishes are not listed. |
| settings.theme-share | no | A theme of T3 is CSS with a background and fonts, and a terminal program has only the colours its terminal gives it. “Colours of your own” in the settings says where it goes: T3 in the browser makes, imports and shares them. |
| settings.broadcast | works | 6d921993048: mail, addresses, keys and prices are dots in messages, the box, files, titles and a shell. What is cut over two rows is hidden as well, in a shell of 80 columns with an address at the edge and a key. A message with three hidden parts was copied: the clipboard had the real text, and the line said so. |
| settings.text | works | 1576ce33e9, 80x24, also ASCII without colours: the clock changes between 24 and 12 hours on the pages at once, stands after a restart, and x and ^Z go back. Width of the text as before. Font, language, room between rows, long lines and animations stand under “Decided elsewhere” with the reason. |
| settings.reader | partly | Plain mode, `t3-tui --plain`: the loop was gone through with Orca 46 in gnome-terminal on a test server, and its log read for what it would speak: filter, open, three approvals, the answer, write, send, reading up. No person who uses a screen reader has tried it. |
| settings.chat | partly | e98620726fb: a thread opens at its end or at the last message of the person. Enter queues or steers. Which tool calls and background updates show is a setting too. Drafts have no formatting setting. |
| settings.render | works | 755df0bc4c: formulas in Unicode or as written, also after a restart; what has no exact form stays as written. Since then they stay as written in a terminal without Unicode, in files too; that was seen in tests only. |
| settings.panels | works | 1576ce33e9, 80x24, also ASCII without colours: a side chat stood beside its thread at 170 columns, and the changes opened beside after a turn, both also after a restart. At 80 columns nothing opened by itself. Links to pull requests can be set to the browser; that one was changed and taken back, but no such link was followed. |
| settings.confirm | works | 755df0bc4c, 80x24, also ASCII without colours: asking before archiving and quitting at the second ^Q took effect at once and after a restart. ^Z took the change back. |
| settings.settle | works | Changed auto-settle inactivity to nine days and reset it. Toggled the PR exception and undid it. 1efc72fa95a: “Snooze times” were set to `90m, friday 07:30`; `z` then offered just these and “Indefinitely”, the second one snoozed until Friday 07:30, and `x` brought the usual ones back. A time it does not know is refused with the reason, but the line with the other times is gone then. |
| settings.rate-limit | works | Independently toggled Snooze until limits reset and Resume after usage limits, observed both values change and reset them. Esc returned. |
| settings.worktree | works | Changed location, tracked checkout source, recursive submodules, semantic branch naming and local-change retention. Reset them. Declined the separate destructive cleanup change after its confirmation. |
| settings.scripts | works | ccf2e368d42: a script was written here with “In new worktrees” and “When settled”, and T3 kept both in its settings for this project. Scripts of a t3.json were taken over one by one after reading them, and one was run from `^K`. |
| settings.git | works | Selected squash merge and edited writing instructions, then reset them. Saw writing styles and the agent-credit option. “Review guide model” and “Review guide instructions” were missing and are there now; the instructions were in the settings of the server afterwards. |
| settings.tools | works | 755df0bc4c, 80x24, also ASCII without colours: a server was added, changed, switched off and on, removed after a question, and switched off for one project only. A skill was switched off for one project. A server whose command does not exist is shown as “Ready”. Signing in was not tried. Repaired since: a command says “On” and that T3 does not try it, and a bad name is refused where it is typed. eadb4d84af: a server at an address without sign-in was “Ready” at once, and a real Claude called its tool with the right words after it was allowed. |
| settings.tool-approval | works | 755df0bc4c, 80x24, also ASCII without colours: two approvals written into T3's settings by hand were listed and one was taken back. Codex itself, which makes them, was not there. T3 has no switch for single tools of a server. ^Z after it took back an older, unrelated setting. Repaired since: ^Z says that only Codex can allow it again, and takes nothing else back. |
| settings.secrets | works | 755df0bc4c, 80x24, also ASCII without colours: with a stand-in for `op`: a source was added, a wrong place failed and a right one worked in “Try it”, a variable read from it, and removing it named what would lose its secret. The real 1Password was not tried. Which account is meant is not checked when it is saved. Repaired since: a wrong reference stays in the line, and the hint for x says “remove it”. |
| settings.background | works | Set Battery saver, changed idle compaction and keep-awake behavior, and selected waiting for the full response. Reset each. The intervals and pauses behind “Advanced” were missing: Git fetch every 90 seconds and “Pause on battery” were set, the profile read Advanced, the server kept just these two, and x brought Balanced back. Retention has its rows under Storage and Usage. |
| settings.labs | works | Enabled fixture-host Thread groups and used the feature. Also toggled Review guides (beta) on. The PR Actions picker still had no guide action. |
| settings.navigation | no | There is no bar with buttons to arrange: every page is in ^K by its name, and what was used last stands first. “Decided elsewhere” in the settings says so to whoever looks for navigation, a menu or destinations. Way out: the sidebar of T3 in the browser has its own setting. |

## 12. Providers and usage

Live fixture host for status and persisted preferences, built-in demo for provider installation and metered usage. Sampled Providers and Usage at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| provider.install | works | 13237315218, tried by a second person at 100x32 and 60x15: Gemini CLI out of the registry, named with its maker. “Not now” downloaded nothing, the yes did, and it was removed again. An agent by its command was added and answered. Codex 0.178.0 was updated: first the folder was not writable, the reason stood there and the old one still worked, then ^R brought 0.180.0. Open: what npm downloaded for a removed agent stays on the machine (123 MB), because T3 only takes programs away that it unpacked itself. Signing in right after adding had failed once without a choice of ways; repaired in 36e4ff2cd2f, not tried again by a second person. An update while that agent works was not tried. |
| provider.configure | works | 755df0bc4c, 80x24, also ASCII without colours: name, command, arguments, a secret variable, and off for one project were changed and stood after a restart. ^Z took the name back. The secret is not in T3's settings file. A wrong command is taken and the list then says “Needs attention”. Arguments with an open quote are taken without a word. “Not now” at an install leaves an empty page. Repaired since: the open quote is refused, “Not now” leaves no page behind, and “Show in Usage” is there, without which a No to counting was for ever. |
| provider.signin | not testable here | Opened the live Codex sign-in method sheet and backed out. Completing authorization and signing out need an authenticated fixture account. |
| provider.accounts | not testable here | Providers showed account status, but the live box had no authenticated accounts or profiles to add, switch, reconnect or remove. |
| provider.health | works | Read live Ready, Not signed in and Not installed states. Actions → Check it again showed progress and Codex was checked. Exited with Esc. |
| provider.updates | works | Disabled and reset live Provider update checks. In the demo, enabled and reset Automatically update provider CLIs. Esc returned to the provider list. |
| provider.catalog | works | 13237315218, tried by a second person: a favourite, a hidden model, one added by its id, and three quick moves, all with an agent by its command. Ctrl+O had the same order and still named the hidden model in the thread that uses it. Two clients that moved a model at the same moment showed the same order afterwards. |
| provider.defaults | works | Set a Replay default and fallback, edited thread title instructions, then reset all three. Returned from Settings. |
| provider.sessions | works | 13237315218, tried by a second person: two made-up conversations of Claude and one of Codex, in folders new to T3, were taken over together after a question and stood there with their words. A session of T3’s stand-in for an agent became a thread, and the agent answered in it. An agent that cannot load a session, deleting one there and more than one page of them were not tried. |
| provider.generators | partly | Tried by its builder alone, with a stand-in that speaks like OpenAI: added with its address and a key, its model chosen for titles, and a new thread got the title it wrote. A wrong key is refused with the words of the service, stays hidden in its line and can be typed again. No real service was asked, which needs a key of somebody. |
| usage.limits | works | With the real accounts of Codex and Claude on homelab-dev, read by a test server of its own: the weekly limits in percent and when they reset, one of them for a single model. The demo showed a reset credit. With a stand-in in T3’s format for quotas a wrong key said why. |
| usage.report | works | 60 made-up answers of Claude in its own file format: after a yes, 18 of them in seven days gave 1.57M tokens, 4 sessions, and shares by agent, model and day, also for 30 days. T3 does not count by project or thread, so there is nothing to show for that. |
| usage.sources | works | Asked for each agent before anything is read. Yes to Claude counted it, Codex stayed left out until its own yes. Further sources of limits are rows in Providers. |
| usage.rates | works | 755df0bc4c, 80x24, also ASCII without colours: a price of one's own for a model without one changed the total by the right amount, stood after a restart, went with x and came back with ^Z. Letters, a negative number and a missing price were refused with the reason. New prices were fetched. Days to keep refuse 0 and ask before fewer. Before anything is counted “Prices of models” leads to a page without prices. Repaired since: that page has the prices, and a day with tokens nobody knows a price for says so. |

## 13. Environments

The live host was the sole authorized T3 server on port 7670. Used separate client settings sequentially for scope verification and the built-in demo for simulated other machines. Sampled Environments list and details at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| env.connect | not testable here | Opened the live T3 Connect row and verified it copied the local link command. Demo linked row showed unlink. Actual sign-in/link/unlink requires a T3 Connect account. |
| env.routes | works | On two servers: a second way by a one-use link, its address changed (the first one was taken meanwhile), tried first, removed. A machine from the network that is not this computer changed its address and stayed connected, its other addresses in the network turned up by themselves. Then it was removed; its threads left the list. |
| env.ssh | works | A machine with a network, a user and an sshd of its own: named in the SSH settings, chosen in “Connect a machine”, its running T3 found and used, nothing started there. Its server and its address changed, and the client came back by itself. |
| env.identity | works | Renamed and back with ^Z. New: “Picture” in the form of a machine; Laptop was in the settings of the server afterwards. The addresses and the MCP address stand in the same form. |
| env.access | partly | Created a read-only link, reopened with separate settings, read a real thread and verified chat send was refused. Returned to the full client, listed and revoked the read-only session. And one more client let in and listed on a second real server. Approving a waiting device needs an account of T3 Connect: such requests only come over its relay. |
| env.expose | partly | “Reachable” copies the command for each way. T3 has no call for it: it is decided where T3 runs, when it starts. A machine that listened on its network was reached there. The switch of the desktop app for its own server belongs to that app. |
| env.forward | works | ^K Forwarded ports, new, asks which machine. Port 5173 of a machine with a network of its own opened here, and curl got its page through the tunnel; x closed it. T3 lists only what its agents and terminals started, so another port is typed; the page said that nothing listens there, which was wrong. |
| env.pick | works | Turned on automatic placement, set one of two machines to “Only when I choose it”, and Ctrl+N said “On the machine with the most free room”. The thread ran on the other one. |
| env.link | works | Two servers linked with an address and a one-use code, and without a code where both reach each other. Changed from Full access to Auto-accept edits, the command line of T3 said the same, then unlinked, and it had no links. |
| env.reader | not testable here | Simulated handoff target had no owning conversation available in this client. Opening a linked reader and then its actual source requires a second authorized environment. |
| env.handoff | works | A thread moved to a second server with its conversation and a file that was not committed, and went on there. In another thread the provider changed with Ctrl+O; “Provider handoff” stood there and the new one answered. |
| env.routing | works | Two servers signed in at a made-up GitHub as the same account, both with “read and act”. #5 of the far one was read through the near one: 23 requests came from there. A comment arrived. The sheet said it helps machines without a sign-in, which was wrong: T3 wants the same account on both. The list of pull requests stayed empty when the first of two machines with a repository was not signed in; now the other one reads it. |
| env.remote-agent | partly | Copied MCP endpoint and revoked an isolated scoped client through Access. A real Claude asked to link another machine: the question named its address, said that anybody can claim one, took a code from there and the access that was chosen, and the agent went on with the answer. A program from outside signs in on a page of T3 in the browser, and only that page can say yes. |
| env.diagnose | works | Opened offline demo laptop diagnosis, copied its report and returned. Confirmed an offered update on a demo host and observed its displayed version change to 0.1.18. |

## 14. Scheduled tasks and workflows

Ran against only the private server. Temporarily enabled workflow files there, copied the in-app hello example into its fixture folder, and started two isolated runs. Scheduled Tasks and Workflows sampled in the demo at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| schedule.list | works | Listed a real task and saw its next time, active run and Ran just now after completion. Marked the row to read run count and project. Esc returned. |
| schedule.edit | works | Created a daily Replay task with project, title, prompt, model and workspace. Edited timing to a one-time date and delivery to an ongoing thread. Returned from the form and verified the row and saved values. |
| schedule.control | works | Paused, resumed, ran immediately, opened its resulting thread, then deleted the fixture with confirmation. The list returned to empty. |
| schedule.webhook | works | ebad0c1672e and 96a8ba05085: filters, duplicate key, coalescing, old requests. On a real server the same delivery twice made one run, a filtered request none, and three requests with one coalesce key made one run with the last body. Skipping old requests needs T3 Connect to hold one, so that is only tested with made-up data. |
| workflow.runs | works | Opened a real waiting workflow, answered, and read its completed step and result. In the demo, selected Write the change → Enter, opened its linked scoreboard thread, and returned to the run with Esc twice. |
| workflow.control | works | Answered the live workflow and saw its result. Cancelled a separate pending run through x and its confirmation. Resumed a paused run in the interactive demo. |
| workflow.definitions | works | 9d93aca4304: the files open in the person's editor. On a real server: saved and undone, refused with T3's reason and line while the file stayed as it was, a new file, deleted and brought back. T3 kept a file that a waiting run needs. The stage of a real run opened its thread. |

Upstream source check for this slice:

- Before ebad0c1672e: scheduled-task webhooks expose **Add filter** and the optional **Duplicate request key** in the web task editor. Set the key to `{{headers.x-github-delivery}}` to dedupe the header used in this fixture. The server runs every qualifying request when `schedule.dedupe` is absent, so the two accepted requests confirm normal default behavior. The TUI gap is configuring the filters and duplicate request key. [Web task editor](../../web/src/components/settings/ScheduledTasksSettings.tsx#L2375), [filter control](../../web/src/components/settings/ScheduledTasksSettings.tsx#L315), [server dedupe](../../server/src/scheduledTasks/webhookDedupe.ts#L56).
- Before 9d93aca4304: T3's web Workflows page has **Definitions**, which mounts `WorkflowDefinitionEditor`. Its Save action calls `saveWorkflowDefinition` when the environment grants permission. The TUI listed the definition but exposed no editor or handoff. [Web Workflows page](../../web/src/components/workflows/WorkflowsPage.tsx#L399), [web definition editor](../../web/src/components/workflows/WorkflowDefinitionEditor.tsx#L127).

## 15. Notifications

Used live Replay requests. Sampled alert settings at 120x40 with ASCII/no-colour.

| ID | Result | Action and limits |
| --- | --- | --- |
| notify.local | works | Both ways seen. A bell in the terminal, and the banner of the system out of kitty and Ghostty 1.3.1 under Xvfb: with another window in front, a thread that asked brought “Input needed” with its title and project to the notification service of the desktop. tmux cannot pass one on, and the setting says so. |
| notify.publish | not testable here | Palette and Access had no publisher control on the unlinked fixture. A linked T3 Connect account and another device are needed to verify publishing and stopping activity. |
| notify.haptics | not testable here | No phone or phone feedback handoff was available. Ctrl+K Haptics had no matches. |
| notify.mobile | not testable here | No registered phone or T3 Connect account was available to receive a push or Live Activity. No matching mobile notification handoff was found in the palette. |

## 16. Everything else

Used the private Linux host and the built-in interactive demo at 80x24. Sampled Browser, Devices, sharing, Diagnostics, Storage and About at 120x40 with ASCII/no-colour. The fixture server's web root returned HTTP 503 because it had no web frontend assets. Browser handoffs could be copied and inspected from the terminal.

### Browser and device previews

| ID | Result | Action and limits |
| --- | --- | --- |
| browser.open | works | Browser → New tab opened two URLs on the fixture's loopback port. Quit, connected via a separately paired TUI configuration, and found the same two tabs in the same thread. Esc returned to the thread. |
| browser.tabs | works | 531ca818e20, with a real Chrome on the machine: another address, back, forward, reload (the page saw `no-cache` when asked without the cache), zoom 150 %. Finding text in a page exists only in T3's desktop app, because the browser there does it. Way out: Enter opens the page in one's own browser. |
| browser.profile | works | 531ca818e20: a profile of one's own began without cookies, kept its own, lost them on request and was removed with its tabs, while the default one kept its cookies. T3 keeps the list with each client. Copying sign-ins from Chrome or Firefox needs the desktop app on the computer that has them, because it reads that browser's own files. |
| browser.viewport | works | 531ca818e20: iPhone SE turned, 150 %, dark. A picture of the page showed it so. Any size and T3's devices can be chosen. |
| browser.capture | partly | 531ca818e20: `i` puts a picture of the page into the message, looked at and correct. Picking an element, drawing on it and recording need a pointer on the picture. Way out: “Open this in T3 Code's browser view”. |
| browser.access | works | Turned host Agent browser access and Preview tunnel off, then restored both through their confirmation and verified both were on. Esc returned from host settings. |
| browser.take-control | works | 531ca818e20: took control, steered the tab while holding it, gave it back. An agent in the tab is only interrupted after a question. That question was tried with made-up data, not with a real agent in the tab. |
| device.sources | works | 09bb2b2a429: turned on from the terminal, which made T3 install its hub, then off and on again. A phone that only a stand-in for `adb` knew was listed. A computer over SSH was tried with the answer of T3, that it is the machine itself. A second computer with devices was not there. Expo and Simlock take an account in the cloud and are changed in the browser, which the row says. |
| device.control | partly | 09bb2b2a429: with the stand-in for `adb` the phone was given to a thread, set to dark, read again as dark and taken back. Touching the screen needs its live picture: `browser.view` opens it. No real phone or simulator was tried: the test machine has none and cannot run an emulator. |
| device.capture | partly | 09bb2b2a429: `i` put a picture of the screen into the message of its thread, through T3 and `adb screencap` of the stand-in. For that T3's hub had to be told not to start its video first, which a stand-in cannot give. Context of touches and recording need the live picture in the browser. |
| device.access | works | On the live host, enabled Agents can use devices through confirmation, then reset it and verified it was off. Esc returned from settings. |

### Sharing, voice and OS actions

| ID | Result | Action and limits |
| --- | --- | --- |
| share.guest | partly | Demo thread Actions → Share with guest copied a masked 24-hour link. Shared threads listed it, and End the link removed it. Live sharing reported that the fixture needs T3 Connect, so a real guest link lifecycle still needs proof. |
| share.guest-input | not testable here | The private server has no T3 Connect account. Guest reading, sending and the owner's decision require a second authorized guest session. The demo link had no guest input. |
| share.prompt | works | 755df0bc4c, 80x24, also ASCII without colours: a link with umlauts, quotes and a model was copied, opened from ^K and from the command line with its text and model. Nothing was sent. A link of another site is refused, an unknown agent is named. Without a remote the repository is left out without a word. |
| share.visual | works | 57c61e5fb2 and the commit after it: a page the agent drew stands in the conversation with its title, “A page the agent made: Snapshots by day”, and b or Enter opens the thread in the browser; over SSH the link was copied. The page itself was not looked at in a browser. An app of an MCP server is named the same way and was not tried. |
| voice.dictate | works | 54cd5304472, ceb45903143: PipeWire with a made-up microphone and a small model of T3 itself. 11 s of a recorded speech came back as the right text in the box, and nothing was sent. `kill -9`, a closed terminal, `^Q` and a window too small to draw the line each ended the recording program. No service in the cloud, no macOS and no real microphone was tried. |
| voice.configure | works | aff896e15cb: place, model, language, one's own and shared words, voice, speed, code and keys stand in one form per machine. A model was downloaded for each direction. Keys were tried with made-up data only. The microphone is the one the system has chosen, there is no choice of it here. |
| voice.listen | works | 54cd5304472: an answer was read by a model of T3 itself, 24.5 s of sound came out of `ffplay`, and that sound turned back into text gave the answer, without its code. `^C` stopped it. mpv and mpg123, services in the cloud and macOS were not tried. |
| os.capture | not testable here | Ctrl+K Capture only found the browser-view handoff. Desktop SnapShot, an OS window picker and its feedback controls require a supported desktop session. |
| os.widget | not testable here | Ctrl+K Open on phone found no match. Placing, using and removing a widget require a phone. |
| os.shortcuts | works | On a real server: `t3-tui list` (also `--json`), `new`, `send` and `run` did each their one thing in half a second and ended, also while another machine was away; a wrong name said so and ended with 1. Any key of a desktop can start them, or a window with `t3-tui --window`. The shortcuts of a phone belong to its own app. |
| os.window | works | Resized the tmux window from 80x24 to 120x40 and back, switched between the split and single-pane layout, and quit and restored the client from the same fixture in a new terminal session. |
| os.tray | partly | A program in a terminal ends with its window, and only one that lives outside can own an icon in the tray. What the icon is for is there: agents go on without this program, its tabs come back, “This computer” says whether T3 runs as a service and copies what installs it, the menu of programs opens it again, and `t3-tui list --json` gives a status bar the number of threads that wait. The icon itself is the desktop app’s. |
| os.frontend | not testable here | Ctrl+K Desktop frontend settings found no match. Applying, reloading and reverting a custom frontend require an Electron desktop session. |
| os.links | works | “This computer” on a small desktop (Xvfb): put into the menu of programs, its `t3code://` links taken from another program after a question that named it, and given back when turned off, taken out of the menu or uninstalled. A link opened as a browser does it (`xdg-open`, as GNOME) came up in a window of Ghostty and of xterm with its text in the box. A link that adds a machine asks first. `b` opens web pages with the usual browser. Without a known desktop, the `xdg-open` 1.1.3 of the test machine takes `t3code://` for a file, whichever program is chosen. Only a browser can be the one for web links; the desktop app has its own. |
| os.cli | works | “This computer” found the command `t3`, its version and place, whether T3 runs as a service, and copies what installs or repairs it: T3’s own script. `t3-tui .` began a thread in the project of that folder, and offered to add a folder that had none. The switch of the desktop app for its own copy of `t3` belongs to that app. |
| os.wsl | not testable here | Ctrl+K WSL found no match. The isolated Linux box has no Windows host or WSL distro selector. |

### Maintenance and diagnostics

| ID | Result | Action and limits |
| --- | --- | --- |
| host.update | works | T3 0.1.17 as a background service of a user of its own. “T3 Code” offered 0.1.18, asked, and the machine came back with it. “Releases” moved it to the nightly of the day. The way back was refused, because its database has changes that 0.1.18 does not know. While it restarted, rows left the form and the bar stayed on another one, so the next Enter hit “Used here”; now the bar goes back with its row. |
| host.restart | works | Stopped and restarted the private host, then saw the connected TUI recover. In host settings switched Continue threads after restarts off, restored it to on and returned with Esc. eadb4d84af with real agents: a turn of Codex cut by a restart went on by itself and ended. With that setting off, ^R sent “Go on.” to Claude, which ran the command again and answered. |
| host.storage | works | Live Storage read disk, database and cleanup results. Its retention shortcut opened host settings and showed the disabled rules. Demo Clean up now reported 325 MB freed, and Make the database smaller changed 12.6 GB to 8.1 GB. Esc returned. |
| host.debug | works | Live Diagnostics displayed processor, memory, recent trace failures and the host's own process tree. c reported Report copied. Esc returned. |
| host.process | works | Started a 90-second sleep in the owned TUI shell and verified its PID and ancestry under the fixture server. In Diagnostics selected the fresh sleep → x → 1 Ask it to end, saw confirmation and verified its PID exited early. Esc returned. |
| host.telemetry | works | 5fccb0d7d5d: three addresses for OpenTelemetry can be set and tried with `t`. A receiver that took the data, one that refused with 401 and one that was not there each gave their sentence, and T3 kept and dropped the addresses in its settings. |
| host.licenses | works | About showed app and live host versions. l opened the third-party licenses, Esc returned, c copied the report, and b copied the support page address as the SSH fallback. |
| host.wrapped | works | c136bed112b: “Year summary”, a page to read with T3's own numbers, title and comparisons. Shown on a real server with 1,731 made-up messages over the year, and with too few to tell anything. `b` leads to the page with the card to share. |
