# Terminal client: the other areas

[design.md](design.md) holds the rules for focus, keys, colours and words. This page says how everything beyond the
conversation is built: from **four blocks**. A builder who needs a fifth asks the design owner first.

## The four blocks

**1. List page.** Rows you move through: pull requests, settings, terminals, scheduled tasks.

- A row is one line: bar, symbol, title, then right-aligned columns, the last one a time, number or value. Bold title:
  needs you or is new. Dim title: quiet. When space runs out the columns go from the left, never the title or the last one.
- The line under the status rule describes the marked row in one sentence, starting with why it has its symbol.
- Headings are dim and cannot be marked. Long parts fold into one line: `▸ 23 settled`.
- The page opens on the row you were on last time. New rows never move the marked row.
- **The marked row is always on screen.** Scrolling with the wheel takes the mark along at the edge, so a letter never
  acts on something you do not see.
- Empty: one sentence that says what would be here, and the key that makes the first one.

**2. Reading page.** Text you scroll and act on: conversation, diff, file, pull request, issue, log, usage.

- It is a column of blocks. The bar marks one block, in diffs and files one line. `n` `p` jump to the next thing that
  matters: your messages, a file, a comment, a match.
- What is long is folded to one line with its result: `▸ 6 checks, 1 failed   4m 12s`.

**3. Sheet.** Asks for one thing and closes. Always above the line you type in, never higher than two thirds.

- **Choose:** rows with a key at the left (`y`, `1`), no cursor. For up to nine fixed answers.
- **Pick:** cursor in the line, typing filters, Enter takes the marked row. For everything longer. `^K` `^O` `^P` are picks.
  What starts with your letters comes before what only belongs to a group of that name, and what cannot be chosen comes
  last. `^K` takes a third of the height.
- **Form:** rows of name and value, `↑` `↓` and Enter. Enter flips yes and no, opens a pick, or puts the text into the
  line. The last row is the action in words, such as `Create pull request`. Closing keeps what you filled in.
- **Confirm:** a choose sheet with `y` and `n`, only for what cannot be undone. Its title names the thing, its first line
  says what is lost. Enter does nothing.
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
| `i` | comment here | `v` | tick: file viewed, file in the commit, one of several rows |
| `m` | all actions for the marked thing | `x` | remove, discard, reset |
| `b` | open in the browser | `r` `s` `z` `u` | rename, settle, snooze, unread; threads only |

- `m` opens a pick with every action for the marked row or block, each with its key. With ticked rows it acts on all of
  them and says how many. An action that cannot run now stays visible, dim, with the reason.
- **Work that takes time** shows in the status rule in place of the state (`Pushing t3/clock-pause`) and never blocks
  keys. The result stands in the hint line for 4 seconds, a failure stays until you press a key, with `^R` to retry.
- **Changes apply at once,** without a save step. `^Z` undoes where T3 can.
- **Browser:** what only a browser can show has a line that says what it is and `b`. Over SSH `b` copies the link too.

## The areas

**Files.** `^P`, a pick over the workspace. Changed files come first, then the ones you read last. A row: path, and
`changed` or the number of files in a folder. Typing `src/` or Enter on a folder looks inside it, so there is no tree.
`Tab` searches inside the files instead; a row is then the line found, with path and number. Enter opens the reading page:
`i` comments into your next message, `c` copies, `e` opens your `$EDITOR` and saves on return. If the agent changed the
file meanwhile, a choose sheet asks: yours, the agent's, or both with marks. Images, PDF and media: `b`.

**Diff.** `^D`. `o` picks what is shown: turn, whole thread, uncommitted, branch, one commit, and the repository when
there are several. A comment appears under its line, marked `goes with your next message`.

**Git and commit.** There is no Git page, it is the diff of `Uncommitted`; the title shows `main ↑2 ↓1`. `v` on a file takes
it out of the commit. `m` has commit, commit and push, push, pull, switch branch, create pull request, publish. Commit is a
form: files, message (written for you, Enter edits it), action. A hook that asks appears as an approval.

**Pull requests.** `^K` "Pull requests", a list. Symbols as for threads: `!` waits for your review, `✗` checks failed, `●`
checks running, `✓` ready to merge, `✎` draft. Columns: project, number, age. `o` picks a saved view. Enter opens the
reading page: state, description, checks, commits, changes, discussion. `m` has merge, work on it in a new thread, ask the
agent, watch, labels, reviewers. **Merge** is a confirm that names the method and the target branch.

**Pull request review.** `^D` on the pull request opens its diff. `i` writes a comment on the line, which waits, marked
`not submitted yet`. `v` ticks a file as viewed and folds it. `m` "Submit review" is a choose sheet: `1` comment, `2`
approve, `3` request changes; `Tab` adds a summary. If new commits came in, the sheet says so first. Comments not submitted
are kept and counted in the status rule. Other people's comments fold when resolved; Enter opens, `Tab` replies.

**Issues.** The same list and reading page as pull requests, without diff. `m` has start work, link to this thread, state,
labels, assign.

**Search.** `^K` finds threads and commands, and from three letters on also messages: a row is then the thread's title with
the words found at the right. Enter opens the thread there, with find already filled in, so Enter goes on to the next match.
Order and results are those of the desktop app. `^F` finds in the page you are on.

**New thread.** `^N` shows the box and four values: project, workspace, model, permissions, taken from the open thread.
`^O` changes any of them in one pick, `^N` `^O` `judo` Enter. Workspace: current checkout, new worktree from a branch, an
existing worktree, no project. Enter starts and opens it, `^S` starts it and leaves you an empty box for the next. Setup
of a worktree is a tool group in the new conversation; its failure offers `^R`. Add and clone project are forms in `^K`.

**Edit from here.** `e` on one of your messages puts it into the line, labelled `Edit from 14:02, later messages go`. Enter
opens a choose sheet: `1` keep the files as they are, `2` also restore the files, with their number. `Esc` gives back the
draft you had. `m` on a message also has rewind to here and fork from here, which opens a new thread.

**Terminal.** `^T` opens the last shell of the thread, or starts one in its workspace. While you see its cursor **every key
goes to the shell except `^T`**, and the line under the title is thick and in the accent colour. `^T` takes the keys back;
the shell keeps running and stays on screen. Now letters are commands: `Esc` returns to where you were, Enter types again,
`PgUp` scrolls, `c` copies, `n` `p` switch terminals, `x` closes one (confirm if something runs), `t` sends a real `^T`.
`^G` and all other keys of ours work again too. The shell gets the full width, no margin, and every row but three. Its
colours are the terminal's own. The cursor is in the shell here, the only exception to "one line". No splits: `n` `p`, or
your own tmux. `^K` "Terminals" lists them: `$` while something runs, command, folder, age. Project actions are in `^K`.

**Images and attachments.** Pasting an image or a path, `^K` "Attach file", or `@`. An attachment is a piece of the text,
`[Image 1: foto.png]`, removed with one Backspace; uploads add `43 %`, a failure `not uploaded` and `^R`. Enter waits for
uploads. A long paste becomes `[Text 1: 214 lines]`. In a conversation it is its own line: Enter shows an image in
terminals that can, otherwise `b` opens the viewer.

**Subagents.** One line in the turn, `▸ 3 subagents, 1 working   4m 10s`, open while they work. A row: symbol, task, model,
duration. Enter opens the subagent as a normal conversation, its title starts with `‹` and the parent's name, `Esc` returns.
Its approvals also appear in the parent. If it takes no messages, the box says `Write to the parent thread`. `x` stops it,
with a confirm. A side chat works the same way.

**Settings.** `^K` "Settings", or any setting directly by its name. A list with headings: name, value. A value you changed
is bold, `x` puts the default back. Enter flips, picks or edits. The foot explains the value and names the default or
where it comes from. `o` picks what it applies to: this terminal, a machine, a project; settings that do not exist there
are not shown. Providers, models, tools and secrets are lists of the same kind, one Enter deeper. Secrets show as `••••`.

**Usage.** `^K` "Usage", a reading page: one line per limit, `Claude, 5 hours   62 %   resets 17:40`, yellow from 80 %, red
when used up. Below it a table by project, model or day. `o` picks the period. A thread that hits a limit shows `▲`.

**Several environments.** One list of threads for all of them. The project column adds the machine, `scoreboard @laptop`, only
when more than one is connected. An unreachable one keeps its rows, all dim with `○` and "Offline", because
their last state may no longer be true. A short break is
not offline: for the first 5 seconds the rows stay as they are. With one connected machine its name is not shown at all; it
appears when there are several or when something is wrong, cut to 20 characters.
`^K` "Environments" is a list: symbol, name,
threads, version, state. Enter opens a form (address, routes, access); connect and update are in `m`. New threads choose
the machine with `^O`. `m` on a thread has "Continue on another environment", which leaves a line with a link on both sides.

**Scheduled tasks.** `^K`, a list: `◷` waiting, `●` running, `✗` last run failed, dim when paused. Columns: when (`daily
03:00`), next run. The foot shows the last result. Enter opens the form, `m` has run now, pause, open last thread.
Workflows are the same list; their questions come as normal requests in a thread.

**Notifications.** Off the page: the terminal title always counts who needs you. A bell and a system notification (OSC 9)
are settings, and come only while the terminal is not in front. On the page: nothing pops up, the count at the top right
is the notification and `^G` goes there. Phone alerts are set up on the phone; settings say so.

## Not decided here

Voice, guest links, themes and diagnostics follow the blocks above and get a paragraph when they are built.
