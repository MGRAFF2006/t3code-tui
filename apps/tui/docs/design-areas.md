# Terminal client: the other areas

[design.md](design.md) holds the rules for focus, keys, colours and words. This page says how everything beyond the
conversation is built: from **four blocks**. A builder who needs a fifth asks the design owner first.

## The four blocks

**1. List page.** Rows you move through: pull requests, settings, terminals, scheduled tasks.

- A row is one line: bar, symbol, title, then columns, all of them right-aligned and the last one at the edge: a time,
  number, value or state. Bold title: needs you or is new. Dim title: quiet. When space runs out the columns go from
  the left, never the title or the last one.
- The line under the status rule describes the marked row in one sentence, starting with why it has its symbol.
- The status rule has what waits or failed at the left (`1 failed`) and how many there are at the right (`4 tasks`,
  with a filter `3 of 11`). It never says `need you`: that is only the count of threads in the title.
- Headings are dim and cannot be marked; on a reading page they are bold. Long parts fold into one line: `▸ 23
  settled`.
- The page opens on the row you were on last time. New rows never move the marked row.
- What makes a new one is the last row of the list, such as `New task` or `Connect over SSH`.
- **Filter** is the same on every list: `f`, letters, Enter opens, `Tab` keeps the filter and goes to the rows, `Esc`
  clears it.
- **Hints** in this order: move, Enter with what it does here, the letters of this page, `o`, `m`, `Esc`. Whatever has
  a letter on the page is in `m` too.
- **The marked row is always on screen.** Scrolling with the wheel takes the mark along at the edge, so a letter never
  acts on something you do not see.
- Empty: one sentence that says what would be here, and the key that makes the first one.

**2. Reading page.** Text you scroll and act on: conversation, diff, file, pull request, issue, log, usage.

- It is a column of blocks. The bar marks one block, in diffs and files one line. `n` `p` jump to the next thing that
  matters: your messages, a file, a comment, a match.
- What is long is folded to one line with its result: `▸ 6 checks, 1 failed   4m 12s`.

**3. Sheet.** Asks for one thing and closes. Always above the line you type in, never higher than two thirds.

- **Choose:** rows with a key at the left (`y`, `1`), no cursor. For up to nine fixed answers: numbers, or `y` and
  `n`.
- **Pick:** cursor in the line, typing filters, Enter takes the marked row. For everything longer. `^K` `^O` `^P` are picks.
  What starts with your letters comes before what only belongs to a group of that name, and what cannot be chosen comes
  last. `^K` takes a third of the height.
- **Form:** rows of name and value, `↑` `↓` and Enter. Enter flips yes and no, opens a pick, or puts the text into the
  line. The last row is the action in words, such as `Create pull request`. Closing keeps what you filled in.
- **Confirm:** a choose sheet with `y` and `n`, for what cannot be undone, goes on out of sight, or loosens a
  protection. Its title names the thing, its first line says what is lost. The safe answer stands first, none is
  marked, and Enter does nothing. What installs, updates or removes a program asks as well.
- A sheet can open one more sheet, not a third. `Esc` closes the top one.

**4. The line.** The one place with a cursor, for messages, comments, filters and values. A label in the rule above it
says what the text will do whenever that is not "send to the agent": `Comment on line 22`, `Rename thread`.

## Rules for all pages

- **Opening:** every page and every action is in `^K` by its desktop name. Only `^P` files, `^T` terminal, `^D` diff and
  `^O` options also have a key. Areas get no new Ctrl keys.
- **Leaving:** `Esc` goes back to exactly where you were, row and scroll included. Pages stack, `^G` leaves them all.
- **Place:** a page takes the place of the conversation. Diff, file and terminal need width: below 160 columns they also
  cover the thread list, from 160 they stand beside the page they were opened from.
- **Title line:** where you are at the left, `Pull requests` or `#412 Keep the time over a pause`; `3 need you ^G` at the
  right on every page.
- **Letters mean the same everywhere:**

| Key | Means | Key | Means |
| --- | --- | --- | --- |
| `Enter` | open, change | `n` `p` | next, previous thing that matters |
| `c` | copy | `f` `^F` | filter rows, find text |
| `e` | edit | `o` | the same page for something else (source, project, period) |
| `i` | write here: comment, answer | `v` | tick: file viewed, file in the commit, one of several rows |
| `m` | all actions for the marked thing | `x` | remove, discard, reset, close |
| `b` | open in the browser | `r` | rename |
| `Shift+↑↓` | move a row, or mark several lines | `s` `z` `u` | settle, snooze, unread; threads only |
| `Shift+N` `Shift+P` | next, previous part of a file | | |

- `m` opens a pick with every action for the marked row or block, each with its key. With ticked rows it acts on all of
  them and says how many. An action that cannot run now stays visible, dim, with the reason.
- **Work that takes time** shows in the status rule in place of the state (`Pushing t3/clock-pause`) and never blocks
  keys. The result stands in the hint line for 4 seconds, a failure stays until you press a key, with `^R` to retry.
- **Changes apply at once,** without a save step. `^Z` undoes where T3 can, on the page where it was done.
- **Browser:** what only a browser can show has a line that says what it is and `b`. Over SSH `b` copies the link too.

## The areas

**Files.** `^P`, a pick over the workspace. Changed files come first, then the ones you read last. A row: path, and
`changed` or `folder`. Typing `src/` or Enter on a folder looks inside it, so there is no tree. A whole name that
nothing has offers to make the file. `Tab` searches inside the files instead; a row is then the line found, with path
and number. Enter opens the reading page: `i` comments into your next message, `c` copies, `e` opens your `$EDITOR`
and saves on return. If the agent changed the file meanwhile, a choose sheet asks: yours, the agent's, or both with
marks. `o` shows a document formatted or as written. Documents and archives show their text; images, PDF and media:
`b`.

**Diff.** `^D`. `o` picks what is shown: turn, whole thread, uncommitted, branch, one commit, and the repository when
there are several. A comment appears under its line, marked `goes with your next message`.

**Git and commit.** There is no Git page, it is the diff of `Uncommitted`; the title shows `main ↑2 ↓1`. `v` on a file takes
it out of the commit. `m` has commit, commit and push, push, pull, switch branch, create pull request, publish. Commit is a
form: files, message (written for you, Enter edits it), action. A hook that asks appears as an approval.

**Pull requests.** `^K` "Pull requests", a list. Symbols as for threads: `!` waits for your review, `?` changes were
requested from you, `✗` checks failed, `●` checks running, `✓` ready to merge, `✎` draft. Columns: project, number,
age. `o` picks a saved view. A project that cannot be read is one row with the reason. Enter opens the reading page:
state, description, checks, commits, changes, discussion. `m` has merge, work on it in a new thread, ask the agent,
watch, labels, reviewers. **Merge** is a confirm that names the method and the target branch.

**Pull request review.** `^D` on the pull request opens its diff. `i` writes a comment on the line, which waits, marked
`not submitted yet`. `v` ticks a file as viewed and folds it. `m` "Submit review" is a choose sheet: `1` comment, `2`
approve, `3` request changes; `Tab` adds a summary. If new commits came in, the sheet says so first. Comments not submitted
are kept and counted in the status rule. Other people's comments fold when resolved; Enter opens, `Tab` replies.

**Issues.** The same list and reading page as pull requests, without diff. `m` has start work, link to this thread, state,
labels, assign.

**Search.** `^K` finds threads and commands, and from three letters on also messages: a row is then the thread's title
with the words found at the right. Enter opens the thread there, with find already filled in, so Enter goes on to the
next match. `^K` also has recent searches. Order and results are those of the desktop app. `^F` finds in the page you
are on.

**New thread.** `^N` shows the box and four values: project, workspace, model, permissions, taken from the open
thread. A new thread never starts with more access than shown. `^O` changes any of them in one pick, `^N` `^O` `judo`
Enter. Workspace: current checkout, new worktree from a branch, an existing worktree, no project. Enter starts and
opens it, `^S` starts it and leaves you an empty box for the next. Setup of a worktree is a tool group in the new
conversation; its failure shows the last lines and offers `^R`. What you type while it starts goes into its box. Add
and clone project are forms in `^K`.

**Edit from here.** `e` on one of your messages puts it into the line, labelled `Edit from 14:02, later messages go`. Enter
opens a choose sheet: `1` keep the files as they are, `2` also restore the files, with their number. `Esc` gives back the
draft you had. `m` on a message also has rewind to here and fork from here, which opens a new thread.

**Terminal.** `^T` opens the last shell of the thread, or starts one in its workspace. While you see its cursor
**every key goes to the shell except `^T`**, and the line under the title is thick and in the accent colour. `^T`
takes the keys back; the shell keeps running and stays on screen. Now letters are commands: `Esc` returns to where you
were, Enter types again, `PgUp` scrolls, `c` copies, `i` puts marked rows into your message, `b` opens a link, `n` `p`
switch terminals, `x` closes one (confirm if something runs), `t` sends a real `^T`. `^G` and all other keys of ours
work again too. The title is the running command. The shell gets the full width, no margin, and every row but three.
Its colours are the terminal's own. The cursor is in the shell here, the only exception to "one line". No splits: `n`
`p`, or your own tmux. `^K` "Terminals" lists them: `$` while something runs, command, folder, age. Project actions
are in `^K`.

**Images and attachments.** Pasting an image or a path, `^K` "Attach file", or `@`. An attachment is a piece of the
text, `[foto.png]`, removed with one Backspace; it uploads at once, `[foto.png, 43 %]`, a failure says `not uploaded`
and offers `^R`. Enter waits for uploads. A long message shows its beginning in the conversation and opens with Enter.
In a conversation it is its own line: Enter shows an image in terminals that can, otherwise `b` opens the viewer.

**Subagents.** One line in the turn, `▸ 3 subagents, 1 working   4m 10s`, open while they work. A row: symbol, task, model,
duration. Enter opens the subagent as a normal conversation, its title starts with `‹` and the parent's name, `Esc` returns.
Its approvals also appear in the parent. If it takes no messages, the box says `Write to the parent thread`. `x` stops it,
with a confirm. A side chat works the same way.

**Settings.** `^K` "Settings", or any setting by its name, which only marks it there. A list with headings: name,
value. A value you changed is bold, `x` puts the default back. Enter flips, picks or edits; what deletes something or
loosens a protection asks first. The foot explains the value and names the default or where it comes from. `o` picks
what it applies to: this terminal, a machine, a project; settings that do not exist there are not shown. Providers,
models, tools and secrets are lists of the same kind, one Enter deeper. Secrets show as `••••`.

**Usage.** `^K` "Usage", a reading page: one line per limit, `Claude, 5 hours 62 % resets 17:40`, yellow from 80 %,
`▲` when used up, with `faster than the time` if it will not last. A source T3 may not read yet asks here. Below it
what was used, by agent, model and day, at API prices and saying that this is not your bill. `o` picks the period. A
thread that hits a limit shows `▲`.

**Several environments.** One list of threads for all of them. The project column adds the machine, `scoreboard
@laptop`, only when more than one is connected. An unreachable one keeps its rows, all dim with `○` and "Offline",
because their last state may no longer be true; for the first 5 seconds the rows stay as they are. With one connected
machine its name is not shown at all; it appears when there are several or when something is wrong, cut to 20
characters. `^K` "Environments" is a list: symbol, name, threads, version, state; its last rows connect over SSH or by
a link. Enter opens a form (ways to it, who may use it, ports, name); update, links, diagnostics and storage are in
`m`. New threads choose the machine with `^O`. `m` on a thread has "Continue on another environment", which leaves a
line with a link on both sides.

**Scheduled tasks.** `^K`, a list: `◷` waiting, `●` running, `✗` last run failed, dim when paused. Columns: when
(`Every day at 06:30`), next run, both in the time of the machine; if yours differs, the foot says whose it is. The
foot shows the last result. Enter opens the form; when is written as text, `daily 6:30`. `m` has run now, pause, open
last thread.

**Workflows.** The same list: the runs, `?` first, below them what starts them. Enter opens the reading page of a run:
what it waits for, its steps with their result and thread, what it touched. `i` answers its question. A question from
one of its threads comes there as a normal request.

**Providers.** `^K`, a list per machine: `✓` ready, `?` needs a sign-in, `✗` broken, quiet when off or not installed.
Columns: version, state. Enter does the next useful thing and its hint names it: sign in, update, install, settings;
update and install ask first. A sign-in is a page with the link and the code, `b` and `c`, and it goes on by itself.

**Projects.** `^K`, a list: name, threads, machine, age, archived ones in a fold. Enter shows its threads in the list,
`Shift+↑↓` orders, `m` has settings, worktrees, add a repository, archive. Removing asks and says what happens to its
threads. A worktree says what keeps it.

**Diagnostics.** A reading page per machine, from `m` in Environments and `^K`; `o` changes the machine. First one
sentence: `homelab is fine` or what is wrong with it. That something could not be measured stands where the number
would be, not here. The same failure is one line with its count, in words a person knows, the internal name only when
it is opened. Then load and memory, failures and warnings of the last day, each one line that opens, and processes
with age, CPU and memory. `x` on a process asks and names it with its thread; a process T3 did not start has no `x`.
`c` copies a report without secrets or message text. The numbers change every 5 seconds, the order of the rows only
when you come back.

**Storage.** A reading page like it: disks with what is free, yellow under 10 %, then what T3 uses, the largest first
(database, worktrees, attachments, logs), and the last cleanup with what it removed and kept. Clean up and reclaim are
in `m` and ask; the question says how much comes free and what is lost. Reclaiming says beforehand that the server
pauses.

**Browser.** `^K` "Browser", a list for the open thread: `Tabs` with title and address, `●` while an agent uses one,
and `Servers` with their port. Enter opens the address in your own browser, for a server on another machine through a
port on this computer; `c` copies it, `x` closes a tab.

**Devices.** `^K` "Devices", a list per machine: `●` running, dim when off. Columns: system, who uses it. `m` has
start, power off (asks), and sources. Enter goes to the browser as below.

**What only a picture can do.** Viewport, capture, annotate, take control and driving a device share one action, `Open
this in T3 Code's browser view`, on a tab, a device or the thread. `^K` finds it as screenshot, record, viewport or
control. It opens the thread in the web app at that tab or device. The line under it says that what you capture there
waits in the box **there**, so you send it from there. Defaults such as profile, viewport and what agents may use are
ordinary settings and need no browser.

**Guest links.** `m` on a thread, "Share with guest", is a confirm: the guest sees everything in the thread, command
output too, for 24 hours. `y` makes the link and copies it. The status rule then says `Shared until Thursday 14:02`,
and `m` has "Stop sharing". What a guest writes comes as a request, `? Guest Request` with name, full text and files:
`y` sends it to the agent with the permissions of this thread, which the sheet names, `n` dismisses it. Words in your
box are yours and dismiss nothing. `^K` "Shared threads" lists all links; `x` ends one. If T3 Connect is missing, the
action says so and leads there.

**Voice.** `^K` "Dictate" records with the microphone of the computer the terminal runs on; over SSH it says that it
cannot. The line reads `Recording 0:12`: Enter and `Esc` both stop, and the text goes into the box where the cursor
was, never to the agent. `^X` discards it. Until the text is there the rule says `Writing it down`. `m` on a reply has
"Read aloud"; the rule says so while it speaks, and any `^C` stops it first. Microphone, where it is transcribed and
the dictionary are settings. Nothing is sent to a new place without asking once.

**Themes.** The terminal keeps its own colours. The setting "Colours" is a pick: from the terminal, ours, or a T3
theme, tried on while you move and put back by `Esc`. A theme gives only the accent and the state colours, each kept
readable and clear in meaning, never a background, font or CSS. Making, editing and sharing themes is for the web app,
`b`.

**Notifications.** Off the page: the terminal title always counts who needs you. A bell and a system notification (OSC 9)
are settings, and come only while the terminal is not in front. On the page: nothing pops up, the count at the top right
is the notification and `^G` goes there. Phone alerts are set up on the phone; settings say so.
