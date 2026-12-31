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

| Key                 | Means                             | Key         | Means                                                      |
| ------------------- | --------------------------------- | ----------- | ---------------------------------------------------------- |
| `Enter`             | open, change                      | `n` `p`     | next, previous thing that matters                          |
| `c`                 | copy                              | `f` `^F`    | filter rows, find text                                     |
| `e`                 | edit                              | `o`         | the same page for something else (source, project, period) |
| `i`                 | write here: comment, answer       | `v`         | tick: file viewed, file in the commit, one of several rows |
| `m`                 | all actions for the marked thing  | `x`         | remove, discard, reset, close                              |
| `b`                 | open in the browser               | `r`         | rename                                                     |
| `Shift+↑↓`          | move a row, or mark several lines | `s` `z` `u` | settle, snooze, unread; threads only                       |
| `Shift+N` `Shift+P` | next, previous part of a file     |             |                                                            |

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

**Text that did not reach its file** is never only in memory: it is on the disk of this client before a sentence says that
it is kept, and also while an editor has it, so a killed client or a closed terminal loses nothing. The way back does not
need the name of the file: one sentence at the start, `^K` "Unsaved edits", and the first rows of `^P`. `^Z` after a saving
that took such a text brings it back as unsaved.

**Files that are no text.** Office files show their words. A PDF and pictures other than PNG need `pdftotext` and `ffmpeg`
on this computer. They get the bytes on their input and no way to open another file or an address, because the file can
be anybody's. Without them the page says what is missing, and `b` opens the browser.

**What one may not do** ([rights.md](rights.md)) is dim with the reason, and the reason comes before a sheet, an editor or
a form in which somebody could write in vain.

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
takes the keys back; the shell keeps running and stays on screen. Now letters are commands: a second `^T` or `Esc`
returns to where you were, Enter types again, `PgUp` scrolls, `c` copies, `i` puts marked rows into your message and
goes there, `b` opens a link, `n` `p` switch terminals, `x` closes one (confirm if something runs), `t` sends a real
`^T`. `^G` and all other keys of ours work again too. The title is the running command. The shell gets the full width,
no margin, and every row but three. Its colours are the terminal's own. The cursor is in the shell here, the only
exception to "one line". No splits: `n` `p`, or your own tmux. `^K` "Terminals" lists them: `$` while something runs,
command, folder, age. Project actions are in `^K`.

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
what it applies to: this terminal, a machine, a project; settings that do not exist there are not shown. [Below](#settings-that-change-how-it-looks-and-acts) is
what this terminal can set. Providers,
models, tools and secrets are lists of the same kind, one Enter deeper. Secrets show as `••••`.

**Usage.** `^K` "Usage", a reading page: one line per limit, `Claude, 5 hours 62 % resets 17:40`, yellow from 80 %,
`▲` when used up, with `faster than the time` if it will not last. A source T3 may not read yet asks here. Below it
what was used, by agent, model and day, at API prices and saying that this is not your bill. `o` picks the period. A
thread that hits a limit shows `▲`.

**Several environments.** One list of threads for all of them. The project column adds the machine, `scoreboard
@laptop`, only when more than one is connected. An unreachable one keeps its rows, all dim with `○` and "Offline",
because their last state may no longer be true; for the first 5 seconds the rows stay as they are. The title
of the list always names the machine, and a known one that is not connected has a line of its own: see "Which machine,
what works, and where the rest is". `^K` "Environments" is a list: symbol, name, threads, version, state; its last row connects
another one. Enter opens a form (ways to it, who may use it, ports, name); update, links, diagnostics and storage are in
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
start, power off (asks), and sources. Enter goes to the browser as below. `e` lists what can be set without seeing the
device (light or dark, size of text, network, place, apps, an address), and `i` puts a picture of its screen into the
message of its thread. "Turn devices on" says that T3 then downloads tools. A computer over SSH is tried with "Try it"
before it is added.

**What only a picture can do.** Viewport, capture, annotate, take control and driving a device share one action, `Open
this in T3 Code's browser view`, on a tab, a device or the thread. `^K` finds it as screenshot, record, viewport or
control. It opens the thread in the web app at that tab or device. The line under it says that what you capture there
waits in the box **there**, so you send it from there. Defaults such as profile, viewport and what agents may use are
ordinary settings and need no browser.

**Speech.** `^K` "Dictate" writes into the message of the open thread and never sends it. Before the first time, and per
machine, one chooses where the voice goes; nothing is chosen beforehand, and the same sentence ("To HOST, turned into text
there", "To PROVIDER in the cloud") stands in the question, under the line while it records and in the settings. When a
place fails, no other one steps in.
The red line is a sheet, so nobody can leave it behind, and the title of the window says it too. A recording that nobody can
see ends: a small window, a question above it, a machine that goes away. It then waits and is not sent by itself. Enter and
Esc write, only `x` throws away. The program that records writes into a pipe and never to a file of its own, so it ends with
this client, also after `kill -9`. The file is private and gone after success, `x` or the next start.
`m` "Read aloud" on an answer asks where in the same way. T3 decides what is read of code and tables. `^C` ends it before
anything else that `^C` does. Record and play programs get fixed arguments, and no address with a key is among them.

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
readable and clear in meaning, never a background, font or CSS. T3's themes name an accent, an error and a warning; what
needs you, is done or works stays ours. The states always differ from each other, also in 256 colours. The accent of a
theme is often the green or purple of one, so it gets paler until it is not, or stays ours (`mixedTheme` in
`src/ui/theme.ts`). With 16 colours or none nothing changes. Making, editing and sharing themes is for the web app,
`b`.

**Notifications.** Off the page: the terminal title always counts who needs you. A bell and a system notification (OSC 9)
are settings, and come only while the terminal is not in front. On the page: nothing pops up, the count at the top right
is the notification and `^G` goes there. Phone alerts are set up on the phone; settings say so.

## Settings that change how it looks and acts

**Whose setting it is.** A page of settings has one owner and never mixes two. The title names it: `Settings This
terminal` or `Settings homelab-dev, for every app`. Its last row leads to the next owner, and a filter that finds
nothing here says `2 in homelab-dev`, Enter goes there. In `^K` the owner stands at the right of every setting. If
both have a word on the same thing, the foot of each names the other.

All of these belong to this terminal. The first value is the usual one.

| Group and name                     | Values                                                             | Decided                                                                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Conversation:** Enter in the box | sends, new line                                                    | With "new line" `^S` sends, always. Putting a draft aside and the other of queue and steer are then in `^K`. Sheets and one-line fields keep Enter.                                                                              |
| Open a thread at                   | the end, my last message                                           | Only when nothing is new. News always wins.                                                                                                                                                                                      |
| Tool calls                         | all, only failed, none                                             | A group that hides some says how many. What runs or waits for you is always shown. `a` still opens all.                                                                                                                          |
| Background updates                 | shown, folded                                                      |                                                                                                                                                                                                                                  |
| Formulas                           | as written, in Unicode                                             | Only if the whole formula can be drawn, otherwise as written. `c` copies the source.                                                                                                                                             |
| **List:** Columns                  | ticks: state, project, machine, branch, pull request, model, age   | Symbol and title always stay. Too narrow, they still go from the left. The pull request is the one T3's own apps show for the thread, not always the newest link, so that both say the same.                                     |
| Order                              | last change, age                                                   | "By hand" is no value: by last change `Shift+↑↓` moves a thread. By age it does not, because a place by hand means nothing in an order by age; the key says so and names this setting. Pinned ones keep their own order in both. |
| Parts                              | working apart, none, by project                                    | One setting for both. Apart is the usual form, as in T3's own apps.                                                                                                                                                              |
| Hidden tags                        | ticks                                                              | They leave the list for a fold, `▸ Hidden by tags 4`. One that needs you is shown all the same.                                                                                                                                  |
| **Look:** Colours                  | from the terminal, ours, a T3 theme                                | See Themes.                                                                                                                                                                                                                      |
| Quiet text                         | normal, stronger                                                   | The desktop's contrast.                                                                                                                                                                                                          |
| Clock                              | 24 hours, 12 hours                                                 |                                                                                                                                                                                                                                  |
| Width of the text                  | 108 columns, all there is                                          |                                                                                                                                                                                                                                  |
| Limits show                        | what is used, what is left                                         |                                                                                                                                                                                                                                  |
| **Pages:** Links to pull requests  | here, in the browser                                               | Links to files always open here; `b` and `m` lead elsewhere.                                                                                                                                                                     |
| Subagents and side chats           | in place, beside                                                   | Beside from 160 columns only.                                                                                                                                                                                                    |
| Changes after a turn               | stay closed, open beside                                           | From 160 columns only, never while you write or read further up, and never with the keys.                                                                                                                                        |
| **Asking:** Ask before             | ticks: deleting a thread, closing a terminal; archiving, unpinning | One row, the first two are ticked. Deleting several at once always asks. So does everything that is not in this list. A terminal asks whether something runs in it or not, because T3 can learn of it a minute late.             |
| `^Q` quits                         | at once, when pressed twice                                        | Nothing is lost by quitting. `^C` always needs two. Chosen by its name in `^K` it never asks.                                                                                                                                    |
| **More:** Keys                     | a page of its own                                                  | See below.                                                                                                                                                                                                                       |
| Broadcast mode                     | off, on                                                            | See below.                                                                                                                                                                                                                       |
| Plain mode                         | off, on                                                            | See below.                                                                                                                                                                                                                       |

**Keys.** A list of all actions with their key, in the parts of `?`. Enter waits for the next key, `Esc` leaves it,
`x` gives the usual one back, `m` gives them all back. Your key takes the place of the usual ones. If somebody in the
same place has it, a sheet names them: `n` leave it, `1` swap. Never changed: `Esc`, Enter, `Tab`, the arrows, `^C`,
`^K`, `?`, and the answers to requests, so there is always a way back. Letters are only for actions without a cursor,
the others need Ctrl or an F-key. Refused with the reason: Cmd, Alt, and Ctrl keys that arrive as another key (`^I`
`^M` `^J` `^H`). What the shell is left with has to be a Ctrl key, and its hint line names the new one. Where an
action works is fixed. The desktop's keys are not taken over, because half of them never reach a terminal. `f` finds an
action by its name or its key. A swap is only offered where both can still be reached with what they get, and `x` also
gives back the key of whoever had taken it. The rules hold for a file written by hand too: what breaks one is ignored
and its row says `not usable`. A file that cannot be read means the usual settings and one sentence, and the first
change keeps it as `settings.broken.json`. `noname --usual-keys` starts without your keys and shows them on this page,
until you change one there.

**Broadcast mode.** Mail addresses, network addresses, keys and tokens show as `••••`, also in the shell, in titles
and in the title of the terminal. The title line says `hidden` as long as it is on. It knows patterns, not every
secret, and says so when it is switched on. `c` copies the real text. A request
with hidden parts says how many there are, so that nobody approves what they cannot see without knowing it.

**Plain mode.** For screen readers, also as `noname --plain`, because nobody finds a setting they cannot read. One
column, no list at the side, no rules, bars or alignment by spaces. Symbols are words: `Failed: Nightly backup check`.
The cursor stands on the marked row, so it no longer tells text from commands: the line at the bottom begins with
`Writing` or `Commands` instead. A screen reader speaks each row that changes. So a row stays where it is: what is new
in a conversation comes below, a request or a sheet too, and a full screen begins at the top again with only the new
rows. A request that is there when the thread opens stands before the conversation. An answer appears in finished
paragraphs, and times that only count on do not change. All of it is one step after drawing (`src/app/plain.ts`), so
every page has it. `scripts/orca` prints what Orca would speak for a list of keys. It is done when somebody who uses a
screen reader has worked through it, not before.

**Decided elsewhere.** The last part of "This terminal" is a fold with what the desktop app can set and this program
does not, each with one sentence, so that a search for it finds an answer: font and size (your terminal), language
(not yet), rows closer or wider (a row is one line), effort as bars (words), wrapping code (always, nothing scrolls
sideways), animations (none), HTML in answers (always the browser), what the thread details show (everything), what
stands first in `^K` (what you used last), skills under `/` (always, and under `$`), merge method per repository (it
asks each time), usage data (this program sends none).

## Agents, tools, secrets and what came before

Seven things people can set on a machine. None gets a new block, and only three get a page of their own in `^K`:

| What                      | Where it stands                                       | Why there                                                       |
| ------------------------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| Settings of an agent      | a settings page, one Enter below its row in Providers | It is a list of names and values like every other.              |
| Another agent or account  | last row of Providers                                 | That is where the first one is missed.                          |
| Tools: servers and skills | a list page, `^K` "Tools"                             | Both are what T3 gives to agents, and both go on and off alike. |
| What runs without asking  | a list page, `^K` by that name                        | It joins two things that only make sense together.              |
| Where secrets come from   | a part of the settings of the machine                 | Most people have none or one.                                   |
| Earlier sessions          | a list page, `^K` "Take over earlier sessions"        | It is needed once per machine and fits nowhere else.            |
| Prices                    | in Usage                                              | Whoever wonders about a price is looking at one.                |

**Typing a secret** is the same everywhere: an agent, a variable, a tool, a request in a thread. Enter on the row
opens a pick "Where does it come from?": `Type it` first and marked, then every source by its name. Without a source
the second row is dim and says why: `From 1Password homelab-dev reads from no source yet`. `Type it` opens the line,
hidden. A source opens the line for a reference, `op://vault/item/field`, readable; the machine then reads it once and
says only whether that worked. If not, the text is back in the line. A secret that is kept shows as `••••`, one from a
source as `from Club`, and the foot has its reference. `x` takes it away and asks, because nobody can bring it back.

### The settings of an agent

What is needed often stands open: the account, the name, on or off, the models. What is set once a year is one fold.
The rule needs no list of fields: a secret and the name stand above, every other field, the arguments and the
variables are in the fold. The fold counts what is not usual, `3 changed`, so that nothing odd hides in it, and a
filter finds what is inside.

```text
 Work   Claude, homelab-dev                                       2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Account
▎  Signed in as                                  mathis@example.com, Claude Max
   API key                                                                 none
   Name                                                                    Work
   Turned on                                                                yes

   Models
   Offered                                   4, 1 of them a favourite, 1 hidden

 ▸ Program, folders and variables                                     3 changed

   Remove Work







─────────────────────────────────────────────────────────────────── 11 settings
 Enter signs out or in with another account.
 ↑↓ move   Enter change   o other agent   m actions   Esc back       ? all keys
```

- It opens with Enter in Providers when nothing is more urgent there, and with "Settings of the agent" in `m`. `o`
  changes to another agent. It is the settings page with an agent as its owner, so `f`, `x`, bold values, `^Z` and the
  foot come with it.
- `Signed in as` leads to the sign-in, or asks before it signs out, with the question T3 gives. `API key` says in the
  foot that usage is billed by the API then.
- A change counts from the next turn, because the program starts again. That is said once after a change: `Changed. It
  counts from the next turn.`
- `Remove Work` is the last row. For an agent that is always there it reads `Set Claude back`. Both ask, with T3's
  question and its consequence.

```text
 Work   Claude, homelab-dev                                       2 need you ^G
────────────────────────────────────────────────────────────────────── ↑ 6 more
   Models
   Offered                                   4, 1 of them a favourite, 1 hidden

 ▾ Program, folders and variables                                     3 changed
   Program                                                               claude
▎  Home folder                                                   ~/.claude-work
   Arguments                                                               none
   Use its own browser                                                       on
   HTTPS_PROXY                                            http://proxy.lan:3128
   TEAM_TOKEN                                                              ••••
   Add variable

   Remove Work






─────────────────────────────────────────────────────────────────── 11 settings
 Keeps a second account apart from the first.  Usually ~/.claude
 ↑↓ move   Enter change   x default   o other agent   Esc back       ? all keys
```

- An empty text means the usual value, which is shown dim. A field that is locked is dim, and the foot says why.
- **Arguments** are one line, written as in a shell: spaces part them, quotes keep them together. Without them there
  is no row.
- **Variables** stand among the fields by their own name. Enter opens a form: name, value, `Secret` yes or no. A
  secret one cannot change its name or become readable unless it is typed again; the form says so on that row before
  somebody tries.

### The models of an agent

```text
 Models of Work   homelab-dev                                     2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Favourites
   Claude Opus 5.5

   Offered
▎  Claude Sonnet 5.5
   Claude Haiku 5.5
   Club tuned                                                      added by you

 ▸ 1 hidden
   Add model









────────────────────────────────────────────────────────────────────── 5 models
 claude-sonnet-5-5
 ↑↓ move   Enter favourite   v hide   Shift+↑↓ order   Esc back      ? all keys
```

- Three parts in T3's order: favourites, offered, and the hidden ones in a fold. The mark goes along with a model that
  changes its part.
- Enter makes it a favourite or takes that back, `v` offers or hides it, `Shift+↑↓` moves it within its part. All
  three can be undone.
- `m` has "Hide all 14 shown" and "Offer all 14 shown" for what a filter found, for agents that bring a hundred
  models.
- `Add model` asks for the id the agent knows it by, then for a name, which may stay empty. Only such a one has `x`.
  On another `x` says: `It comes with the agent. v hides it.` One of your own cannot be hidden; `v` says so.

### Another agent or account

```text
 Providers   homelab-dev                                          2 need you ^G
────────────────────────────────────────────────────────────────────────────────
 ✓ Codex                                     v0.92.0    Signed in · ChatGPT Pro
 ✓ Claude                                     v3.1.2     Signed in · Claude Max
   Pi                                                             Not installed
   Another agent or account









 Which agent? ──────────────────────────────────────────────────────────────────
▎  Claude                                a second account, there is one already
   Codex                                 a second account, there is one already
   ChatGPT                         Codex with your subscription, T3 installs it
   OpenCode

──────────────────────────────────────────────────────────────────────── 4 of 4
 ❯ Type to filter
 Enter choose   ↑↓ move   Esc back                              ^K all commands
```

1. The last row of Providers, `Another agent or account`, opens a pick with the kinds of agents. The note says when it
   would be a second account.
2. The line asks for the name, with a free one already in it: `Claude 2`. Enter adds it.
3. If there is one of this kind already and the program has a home folder, the line asks for that, filled in with
   `~/.claude-2`. The words above it: `Without a folder of its own it shares the sign-in of Claude.` `Esc` leaves it
   shared, and the settings say `the same as Claude` on that row.
4. The sign-in opens by itself. `Esc` there leaves an agent that is not signed in: a row with `?` in Providers,
   nothing lost.

Installing comes in between where the program is missing, with its question. Nobody has to find the settings on the
way.

### Tools

```text
 Tools   homelab-dev                                              2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Every agent here gets
 ✓ docs                                                                   Ready
▎? linear                                                         Not signed in
 ✗ sqlite                                                                Failed
   release-bot                                                              Off
   Add server

   Agents have by themselves
 ✓ GitHub                                        Claude, Codex            Ready
 ✓ old-search                                           Claude            Ready

 ▸ 14 skills, 1 off







 1 not signed in, 1 failed ────────────────────────────────────────── 6 servers
 https://mcp.linear.example/mcp   It wants a sign-in first.
 ↑↓ move   Enter sign in   v off   x remove   o project   Esc back   ? all keys
```

- Three parts: what T3 gives to every agent here, what agents have in their own settings, and the skills in a fold.
  The parts are named by who gets what, because that is the question. `o` changes to a project or another machine.
- `✓` ready, `?` not signed in, `✗` failed, `◌` still checking, nothing and dim when off. The foot has the command or
  address and the reason in one sentence, such as `Codex could not start it.` Never a secret.
- Enter does what the row needs, and its hint names it: `sign in`, otherwise `change`. For a server an agent has by
  itself it is `give to all`: the same form filled in, only its keys have to be typed again, and the form says so. T3
  never writes into the settings of an agent, so such a row has no `x`; `v` keeps it out of threads of T3, and the
  foot says that it stays in the agent.
- `v` switches a server or a skill off and on. It can be undone, so it does not ask. `x` removes a server and asks;
  the question says that its sign-in and its kept keys go too.
- `m` has sign out, "Check again", copy the command or address. If this client may not change servers, all of it is
  dim with T3's reason.
- **Skills:** name and state, in the foot what it is for and which agents know it. T3 finds them and cannot make any,
  so there is no row to add one, and Enter shows the whole description.

```text
 Tools   scoreboard on homelab-dev                                2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Only agents in scoreboard get
 ✓ bouts                                                                  Ready
   Add server

   Every agent on homelab-dev gets
 ✓ docs                                                                   Ready
 ? linear                                                         Not signed in
▎  sqlite                                                        Off, only here

 ▾ 14 skills, 2 off, 1 of them only here
 ✓ competition-rules                                                         On
   release-notes                                                 Off, only here
 ✓ scoreboard-style                                                          On
 ✓ serve-ace                                                                 On
 ✓ sql-review                                                                On
   ↓ 9 more



 1 not signed in ──────────────────────────────────────────────────── 4 servers
 uvx mcp-server-sqlite --db ~/bouts.db   homelab-dev has it on.
 ↑↓ move   Enter show   v on   x as homelab-dev   Esc back           ? all keys
```

- In a project the servers of the machine can only be switched, for this project alone: `Off, only here`, bold like
  every value that was changed. `x` lets the project do as the machine does again. `m` has "Change it on homelab-dev",
  which goes there.
- A server added here belongs to the project. One with the same name as one of the machine takes its place, and the
  foot says so.

```text
 Tools   homelab-dev                                              2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Every agent here gets
 ✓ docs                                                                   Ready
 ? linear                                                         Not signed in
   ↓ 9 more





 sqlite ────────────────────────────────────────────────────────────────────────
   Name            sqlite
   Runs            a command on homelab-dev
▎  Command         uvx mcp-server-sqlite --db ~/bouts.db
   BOUTS_TOKEN     ••••
   Add variable
   Starts          when an agent first needs it

   Save

 1 not signed in, 1 failed ────────────────────────────────────────── 6 servers
 Agents get it in their next session.
 Enter change   ↑↓ move   Esc back                                   ? all keys
```

- `Runs` flips between a command and an address, and the rows below follow: `Command` and variables, or `Address` and
  headers. The command is one line, written as in a shell. `Starts` is only there for a command.
- **A value:** `Add variable` asks for the name, then `1` secret or `2` readable, then for the value; a secret one is
  hidden. One sheet follows the other, none lies on a third. `${NAME}` in a value reads it from the variables of the
  machine, which the line says above it. A kept secret shows `••••` and stays, also under a new name, until somebody
  types another one.
- An address has one more row, `Own client for the sign-in none`. It is a form of its own for the few services that
  want one.
- What is wrong is said on `Save` in T3's words, and the form stays open. `Esc` keeps what was filled in until the
  program ends, but not a secret.
- **Sign in** is the page Providers has: the link, `b` and `c`, and the line for what the browser shows at the end.
  The words above the line: `The browser ends at a page that does not load. Copy its whole address and paste it here.`

### What runs without asking

```text
 Without asking   homelab-dev                                     2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Permissions of new threads
   homelab-dev                                                       Supervised
▎  scoreboard                                                       Full access
 ▸ 2 projects as homelab-dev says

   Always allowed, until taken back
   Start new threads                                  judo-club-site      Codex
   Open a page in the browser                         judo-club-site      Codex

   What an agent allows in its own settings is not known here.









────────────────────────────────────────────────────────────── 2 always allowed
 Runs every command and changes every file without asking.
 ↑↓ move   Enter change   o machine   Esc back                       ? all keys
```

- The page answers one question, so it has both halves: the permissions that new threads begin with, and what somebody
  allowed for good. Either alone would leave the reader with a wrong picture.
- **Above:** the machine and every project that differs, the others in a fold. The foot says what the word means, in
  one sentence for each of the four. Enter changes it like in the settings and asks before it loosens. Threads that
  exist keep what they have; their own row is in `^O`, and the foot says so after a change.
- **Below:** what was answered with `p` and Enter. T3 keeps this only for its own tools when Codex asks, for one
  project each. The title says what the tool does; the foot has its name, `create_threads`. `x` takes it back at once
  and does not ask, because this can only make things safer: `Codex asks again the next time.`
- The last line is always there. Nobody should take an empty list for "nothing runs by itself".
- Ways here: `^K` ("approvals", "permissions" and "always allow" find it), `m` in Tools, and after `p` the hint line
  says `Allowed in scoreboard from now on. ^K “Without asking” takes it back.`
- Empty lower half: `Nothing is allowed for good. p on a request of Codex for a tool of T3 does it.`

### Where secrets come from

It is a part named `Secrets` in the settings of a machine, not a page: one row for each source, its name and
`1Password`, and `Add 1Password` at the end. Enter opens a form: name, account, `Try it`, and `Used by` with what
reads from it. `Try it` asks for one reference, has the machine read it once and says only `It works.` or why not; the
line above warns that 1Password may ask for a finger on that machine. `x` asks, and the question lists what becomes
empty: `Codex loses its OPENAI_API_KEY.` A source of a kind this program does not know can only be removed.

A machine that cannot read from a source has one dim row, `Secrets typed ones only`, with T3's reason in the foot. The
same reason stands wherever a secret is typed, so that nobody has to come here to learn it:

```text
 Work   Claude, homelab-dev                                       2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Account
   Signed in as                                  mathis@example.com, Claude Max
   API key                                                                 none
   Name                                                                    Work
   Turned on                                                                yes

   Models
   Offered                                   4, 1 of them a favourite, 1 hidden







 Where does the API key come from? ─────────────────────────────────────────────
▎  Type it                               kept on homelab-dev, never shown again
   From 1Password                          homelab-dev reads from no source yet

──────────────────────────────────────────────────────────────────────── 2 of 2
 ❯ Type to filter
 Enter choose   ↑↓ move   Esc back                              ^K all commands
```

- **For a request of an agent:** the field for typing has the cursor at once, as today. If there is a source and the
  request is for a single value, the hints have `^O from 1Password`; the line then takes a reference, and `^O` goes
  back to typing.
- **A secret for the agent without being asked:** `^K` "Give the agent a secret", also with a draft in the box. The
  line asks for its name, `TEAM_TOKEN`, then the pick above follows. What comes back goes into the box where the
  cursor was, `[TEAM_TOKEN, secret]`, and nothing is sent. The rule says once: `The agent can read it for a day, in a
  private file.` Backspace takes the words out of the message, not the file, and the hint line says so.
- A key pasted into the box by mistake: the rule says `This looks like a key. ^K keeps it as a secret`, and that
  command stands first there and turns it into such a piece. Enter still sends it as it is. A warning is no wall.

### Taking over earlier sessions

```text
 Earlier sessions   homelab-dev                                   2 need you ^G
────────────────────────────────────────────────────────────────────────────────
▎  scoreboard                          Claude, Codex    14 conversations     5h
   lab-protocols                              Claude     3 conversations     3d
   exam-notes                                     Pi    22 conversations    4mo

 ▸ 1 folder is in T3 already














───────────────────────────────────────────────────────────────────── 4 folders
 ~/Projects/scoreboard   They go into the project you have.
 ↑↓ move   Enter take over   v tick   o machine   Esc back           ? all keys
```

- What people did with Claude, Codex or Pi before T3, by folder, the newest first. Columns: agent, how many, when
  last. Looking takes seconds; the status rule says `Looking through homelab-dev`, and nothing is read before the page
  is opened.
- Enter asks: `Take over 14 conversations? They become threads in scoreboard. Claude and Codex keep their own copies.`
  It says too that there is no undo, only deleting them in the list. If T3 has no project for the folder, it says that
  one is made.
- `v` ticks several folders; the question then counts them all, and they are taken one after the other. A folder that
  fails does not stop the next one.
- While it runs the row says `taking over`. After that the result stands for 4 seconds, `13 taken over, 1 was empty or
  here already`, and the row goes into the fold. Enter on a row in the fold shows its threads in the list.
- The row comes back when there are new conversations in the folder. If T3 stopped looking, the last row says: `There
  may be more. T3 looked at the newest.`
- Ways here: `^K`, `m` in Projects, and one line on the page for the first thread while a machine has no threads at
  all.

### Prices

```text
 Usage   Last 7 days                                              2 need you ^G
──────────────────────────────────────────────────────────────────── ↑ 31 lines
   By model
   claude-opus-5-5  Claude                         50 %        93M       $62.00
   gpt-6  Codex                                    28 %      52.1M       $34.72
   claude-haiku-5-5  Claude                        20 %      37.2M       $24.80
▎  local  Pi                                        2 %      3.72M     no price

   Prices
   412 models                                                    fetched 2h ago


 What does local cost? ─────────────────────────────────────────────────────────
   Input           $0.30 for a million tokens
▎  Output          not set
   From the cache  like input
   Into the cache  like input
   Counts as       itself

   Save

────────────────────────────────────────────────────────────────────────────────

 Enter change   ↑↓ move   Esc back                                   ? all keys
```

- Prices belong to Usage, below `By model`: how many T3 knows and when they were fetched. `m` has "Fetch newer
  prices"; the result says how many there are now, and the costs above follow.
- A row under `By model` can be marked, as a tool call in its group. Enter opens the form for this model. `no price`
  is the place where most people will find it, so its foot says: `Enter sets what it costs.`
- The form has dollars for a million tokens. Input and output are needed, the cache may stay like input. `Counts as`
  picks another model whose price and sums it joins, for a preview or a second name of the same one; the four prices
  are dim then.
- A price of your own is bold, and the foot names the usual one if there is one. `x` brings that back. It belongs to
  the machine and holds in every app, which the foot says too, because the page adds up several machines.
- Prices change what is shown, never what is paid. The sentence about API prices stays above.

### Text generators and usage sources

Both are rows in Providers, as in the desktop app, in two folds below the agents. They answer this machine, have an
address and a key and go on and off like an agent, so a page of their own would only repeat this one. Each fold is
closed while it is empty or everything in it is well, and open when something failed. Its name then says how many
there are, `▸ 2 text generators`.

```text
 Providers   homelab-dev                                          2 need you ^G
────────────────────────────────────────────────────────────────────────────────
 ✓ Codex                                     v0.92.0    Signed in · ChatGPT Pro
 ✓ Claude                                     v3.1.2     Signed in · Claude Max
   Another agent or account

 ▾ Text generators
▎✓ Club server                                                           No key
   OpenRouter                                                               Off
   Add text generator

 ▾ Usage sources
 ✓ Club hub                                                         Read 2m ago
 ✗ quota.lan                                                  Could not be read
   Add usage source






 1 failed ───────────────────────────────────────────────────────── 6 providers
 http://ollama.lan:11434/v1   Writes titles and commit messages here.
 ↑↓ move   Enter change   v off   x remove   o machine   Esc back    ? all keys
```

- **Text generators** write titles, commit messages and pull requests. No thread runs on them; the foot says so. `Add
  text generator` is a pick of the known services and `Your own address`. A known one only asks for its key, one of
  your own for the address and then for a key, which may stay empty. T3 asks the service for its models before it
  keeps it, and the status rule says so.
- Enter opens a form: name, address, key, `Try it`. `Try it` has a model answer once and says which one did; the foot
  of the row says that this costs a fraction of a cent.
- **Who uses it** is decided where the text is written: "Text generation model" and "Source control writer model" in
  the settings of the machine. Their pick has the models of the agents first, then those of every text generator under
  its name, and `Add text generator` as the last row. A generator that does not answer stands there dim with the
  reason. After the first one was added, the hint line says `Added. ^K “Text generation model” chooses it.`
- **Usage sources** know what is left of a subscription. `Add usage source` asks with `1` a CLIProxyAPI hub or `2` an
  address in T3's format, then for the address and the key; only a hub needs one.
- A source that cannot be read keeps its last limits in Usage, and there one line under them names it. Enter on that
  line leads here. `m` in Usage has "Usage sources".
- A new address needs its key again, because T3 never sends a key to another one. The form empties the key as soon as
  the address changes and says why.
- `v` turns off and on, `x` removes and asks. The question for a text generator says what writes the texts from then
  on.

## Which machine, what works, and where the rest is

Decided on 2026-12-30, after somebody whose threads all run on another machine opened the program at home, saw "61
settled" and no way on. It replaces two older rules: that the name of a single machine is not shown, and that a flat
list is the usual form.

```text
 Threads   laptop                                                 2 need you ^G
────────────────────────────────────────────────────────────────────────────────
 ○ homelab-dev is not connected                                    a connect it

▎! Add keyboard control for penalties     Pending Approval  scoreboard      11m
 ? Which date format for the training c…  Awaiting Input    judo-club-site  19m
 ✓ Golden score timer drifts after a pa…  Done              scoreboard      30m
   Move member list to server rendering                     judo-club-site   2h

 ▾ Working 3
 $ Watch the restore run                  Running command   homelab          5m
 ● Refactor the alert rules               Working           homelab         12m
 ● Read the bracket from the PDF          Working           scoreboard      26m

 ▸ Snoozed 1   ▸ Settled 61






 3 working ────────────────────────────────────────────────────────── 7 threads
 scoreboard  Pending Approval  Opus 5.5  feat/penalty-keys
 ↑↓ move   Enter open   f filter   s settle   a connect   ^Q quit    ? all keys
```

### The machine

- **The title of the list always names what it shows:** `Threads laptop`, with two `homelab-dev, laptop`, from three
  on `3 machines`. Cut to 20 characters each. The project column says `@laptop` only when several are connected, as
  before.
- **A machine that is known but not connected gets one line** above the rows, `○ homelab-dev is not connected a
  connect it`. Several: `○ homelab-dev and 2 more are not connected a connect`. It is quiet, never yellow, because
  nothing is broken, and it is no row: the mark does not stop there. While it connects the line says `○ homelab-dev is
  connecting, 4s`.
- **Known** means: this program was connected to it once and has no access any more, or a connected T3 has a link to
  it. The hosts of the SSH settings do not count here, they may be anything.
- **It goes away** when all of them are connected, or for one machine by `^K` "Leave homelab-dev out", which
  "Environments" takes back. Somebody with one machine has no known second one and never sees the line.
- A machine with rows in the list that is away for the moment has no line. It keeps `laptop offline` at the right of
  the title.

### What works

- **"Working" is a part of its own, as in T3's own apps, and that is the usual form.** Above it stand `Pinned` and `Active`, below it the
  snoozed and settled ones: see "The parts of the thread list", which also has the newest pictures. No heading "Needs
  you": the symbols, the bold titles and `2 need you ^G` say it, and such a part would move a row each time you read one.
- It is a fold that is open, `▾ Working 3`, so Enter closes it where room is short, and it stays closed. The other
  folds get the same form and the words of the desktop: `▸ Snoozed 1 ▸ Settled 61`. The word Working and its count are
  cyan, but not bold.
- **With none it says `Working 0`,** quiet and without a triangle, as long as any thread is open. That no agent works
  is an answer, a missing part is a question.
- **The status rule counts at one fixed place,** `3 working` at the left, `7 threads` at the right, also when the part
  is closed or out of sight, and with every setting of "Parts". It is not at the top: there stands only what wants
  something from you. Its threads are in the order in which you wrote to them, so a running answer never moves one.
- **A row changes its place at two moments only:** when its agent begins, and when it stops or asks. The mark stays on
  its thread and goes along, so a key always meets the thread you see marked. While you move or type a filter the list
  keeps its order; it catches up one second after the last key.
- **`n` leads to it with one key,** and `p` back: they go to the next and previous part and mark its first thread. While
  the part is out of sight the rule names the key beside the count, as the title does with `^G`: `3 working n`, or `p`
  when it lies above. So with 30 open threads it is there to be seen, and one key away. A click on the count does the same.
- "Parts" in the settings has `working apart` first. Whoever chose another
  value keeps it. Pinned threads stay on top while they work, and a project's part keeps its working threads.

At 60x15 the empty rows go, and the line about the other machine stays. At 120x40 the list is 42 wide; the words for
the state go, the parts stay.

```text
 Threads   laptop                             2 need you ^G
 ○ homelab-dev is not connected                a connect it
▎! Add keyboard control for penalt…  Pending Approval   11m
 ? Which date format for the train…  Awaiting Input     19m
 ✓ Golden score timer drifts after…  Done               30m
   Move member list to server rend…                      2h
 ▾ Working 3
 $ Watch the restore run             Running command     5m
 ● Refactor the alert rules          Working            12m
 ● Read the bracket from the PDF     Working            26m
 ▸ Snoozed 1   ▸ Settled 61

 3 working ────────────────────────────────────── 7 threads
 scoreboard  Pending Approval  Opus 5.5
 ↑↓ move   Enter open   f filter   s settle      ? all keys
```

```text
 Threads   homelab-dev, laptop            │                                                               2 need you ^G
──────────────────────────────────────────│─────────────────────────────────────────────────────────────────────────────
▎! Add keyboard control for penalt…   11m │
 ? Which date format for the train…   19m │
 ✓ Golden score timer drifts after…   30m │
   Move member list to server rende…   2h │
                                          │
 ▾ Working 3                              │
 $ Watch the restore run               5m │
 ● Refactor the alert rules           12m │
 ● Read the bracket from the PDF      26m │
                                          │
 ▸ Snoozed 1   ▸ Settled 61               │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │   Enter opens the marked thread
                                          │   ^N    starts a new one
                                          │   ^K    finds threads and commands
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
                                          │
 3 working ──────────────────── 7 threads │─────────────────────────────────────────────────────────────────────────────
 scoreboard @homelab-dev  Pending Approval│
 ↑↓ move   Enter open   f filter   s settle   z snooze   ^Q quit                                             ? all keys
```

### The first screen, when nothing is open

```text
 Threads   laptop
────────────────────────────────────────────────────────────────────────────────

   Nothing is open here. This is laptop, the computer you are at.

   Is your work on another machine?
▎  homelab-dev                                                  laptop knows it
   judo-pi                                                 in your SSH settings
   Another machine                                        over SSH or by a link
   New thread                                                         on laptop

 ▸ Settled 61









─────────────────────────────────────────────────────────────── no open threads
 Enter connects it and shows what is open there.
 ↑↓ move   Enter connect   ^K commands   ^Q quit                     ? all keys
```

```text
 Threads   laptop
   Nothing is open here. This is laptop, your computer.

   Is your work on another machine?
▎  homelab-dev                              laptop knows it
   judo-pi                             in your SSH settings
   Another machine                    over SSH or by a link
   New thread                                     on laptop

 ▸ Settled 61


─────────────────────────────────────────── no open threads
 Enter connects it and shows what is open there.
 ↑↓ move   Enter connect   ^Q quit               ? all keys
```

- It is the list itself, with rows, not a page before it. It stands there while nothing is open on the connected
  machines, and the first open thread replaces it. The question and its machines are only asked until a second machine
  was connected or a thread was opened in this program once. After that an empty list says `Nothing is open on
  laptop.` with `New thread` below it, and a known machine has its line as always. The mark is on the first known
  machine; with none it is on `New thread`.
- The first sentence says what is here and which computer this is, the question says what may be wrong, the first row
  is the answer. **Enter alone leads to your work.**
- Here the hosts of the SSH settings do stand, three at most, after the known ones. `Another machine` opens the sheet
  with all of them. Without any, only `Another machine` and `New thread` are there.
- If there are no threads at all the page for a first project keeps its rows and gets `Another machine` as one more.
- The question about symbols waits until the first thread was opened. Nothing may cover this screen.
- If a machine is found but refuses, the row says why: `homelab-dev needs new access`, and Enter does the same.

**No machine answers.** Where the threads would be stands `Connecting to tatami`, and after ten seconds with a try that
failed, or at once when the machine refuses:

```text
   tatami does not answer yet.
   Nothing answers at its address. T3 Code may not run there, the machine may be off, or its
   address may be another one now. It is tried again by itself. Enter shows more, ^R tries it now.
```

- The reason is in plain words, never those of a protocol, and says `may` where this client only guesses. `Enter` leads to
  the page of the machine, which has T3's own report.
- When something does answer at its address, only not as it should, it says `tatami is not connected yet.` instead.
- Once it stands there it stays until a machine connects. A new try changes no word, so nothing flickers.
- With several machines it says `None of your 3 machines is connected.` only when that is so for all. As long as one is
  connected or can still come, the others are only named at the right of the title. The page for a first project says the same.

### Connect a machine

`a` in the list, `^K` "Connect a machine", also found as add, pair, SSH and environment. The two rows at the end of
"Environments" become one that opens it.

```text
 Threads   laptop                                                 2 need you ^G
────────────────────────────────────────────────────────────────────────────────
 ○ homelab-dev is not connected                                    a connect it

 ! Add keyboard control for penalties     Pending Approval  scoreboard      11m
 ? Which date format for the training c…  Awaiting Input    judo-club-site  19m
 ✓ Golden score timer drifts after a pa…  Done              scoreboard      30m
   Move member list to server rendering                     judo-club-site   2h







 Connect a machine ─────────────────────────────────────────────────────────────
▎  homelab-dev                                                  laptop knows it
   judo-pi            pi@192.0.2.14                        in your SSH settings
   homelab            root@192.0.2.10                      in your SSH settings
   By a link          `t3 pair` prints it there

──────────────────────────────────────────────────────────────────────── 4 of 4
 ❯ A name, or user@host
 Enter connect   ↑↓ move   Esc back                             ^K all commands
```

- Known machines by name first, then the hosts of the SSH settings, `By a link` last. One that is in both is one row,
  with the way through T3. What is connected already is not there. Typing filters; `user@host` that nothing matches
  becomes a row.
- **Enter does everything.** Known by a T3: that T3 gets a one-time access for this program, the address is tried from
  this computer, and it is kept. By SSH: it looks for a T3 that runs there. The status rule says the step in words,
  `Asking laptop for access`, `Trying homelab-dev`, and `^C^C` stops it. The end is the list with the new rows and
  `homelab-dev is connected. 3 working, 2 need you.`
- **It goes on by itself only where nothing is changed over there.** If one address fails it tries the others. It
  never goes from T3 to SSH without asking, because SSH may want a password.
- **Nothing is installed or started unasked.** T3 is there but does not run: `Start T3 on judo-pi?`
  with the command and the version, `n` first. Below: `It keeps running when you quit. If it has stopped, this program
  starts it again when it connects.` It is not there: `Install T3 on judo-pi?` says the same and names the folder. Its
  files are there, but not where T3 looks: that is said, and no start is offered, because a second one could run beside
  the first. A T3
  that runs is used as it is, and never updated on the way.
- **A failure says what worked, what did not, and the ways left,** the best first. No way is offered that cannot work.

```text
 Threads   laptop                                                 2 need you ^G
────────────────────────────────────────────────────────────────────────────────
 ○ homelab-dev is not connected                                    a connect it

 ! Add keyboard control for penalties     Pending Approval  scoreboard      11m
 ? Which date format for the training c…  Awaiting Input    judo-club-site  19m
 ✓ Golden score timer drifts after a pa…  Done              scoreboard      30m
   Move member list to server rendering                     judo-club-site   2h





 homelab-dev could not be connected ────────────────────────────────────────────
   laptop got access for you, but http://homelab-dev:3773 does not answer from
   this computer.

   1  Go through SSH      it is in your SSH settings too
   2  By a link           `t3 pair` on homelab-dev prints it
   3  Try again

────────────────────────────────────────────────────────────────────────────────
 Your threads on laptop are not touched.
 1 2 3 choose   ↑↓ move   Esc back                                   ? all keys
```

| What happened                           | What it says                                                                 | First way                                   |
| --------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------- |
| The T3 in between may not give access   | `Your access to laptop does not include giving access to others.`            | SSH, if it is known there, otherwise a link |
| The link between them does not allow it | `The link from laptop to homelab-dev does not allow new access.`             | the same                                    |
| T3 there is too old for it              | `T3 on homelab-dev is too old to let this program in through laptop.`        | the same                                    |
| It refuses                              | `homelab-dev refused access through laptop.`                                 | the same                                    |
| The T3 in between does not reach it     | `laptop does not reach homelab-dev at the moment.`                           | the same, then try again                    |
| The address does not answer here        | `laptop got access for you, but ADDRESS does not answer from this computer.` | SSH, then a link                            |
| Something else answers there            | `At ADDRESS is judo-pi, not homelab-dev.`                                    | a link                                      |
| Versions do not fit                     | which side is older, and how to update it                                    | none, only `Esc`                            |
| SSH fails                               | the last line that `ssh` wrote                                               | try again                                   |

## Accounts for code and issues

One page for each machine, `^K` "Code and issues", also found as GitHub, GitLab, Bitbucket, Linear, Jira, account,
token and source control. `o` changes the machine. It answers one question first: as whom does something go out for
this repository.

```text
 Code and issues   homelab-dev                                    2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   For someone/lab-protocols
▎  Comments, reviews and merges                                         someone
   Pushes                                       with Git's own access, over SSH

   Accounts
 ✓ GitHub                                                               someone

 ▸ Connect GitLab, Bitbucket, Linear, Jira or 6 others











───────────────────────────────────────────────────────────────────── 1 account
 It is the account of github.com.
 ↑↓ move   Enter change   o project, machine   Esc back              ? all keys
```

This is what most people see: one account, no exception. Nothing about exceptions, tokens or other forges stands
there.

```text
 Code and issues   homelab-dev                                    2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   For judo-club/scoreboard
▎  Comments, reviews and merges                                       judo-club
   Pushes                                       with Git's own access, over SSH
   Issues from                                            Linear judo-club: SCO

   Accounts
 ✓ GitHub  2 accounts, 1 exception                                      someone
 ? GitLab  git.club.lan                                                 refused

   Issue trackers
 ✓ Linear judo-club  1 project                                          Someone
 ✓ Linear second-club  no project yet                              Someone else

 ▸ Connect Bitbucket, Jira or 6 others





 1 to look at ────────────────────────────────────────────────────── 4 accounts
 The exception for judo-club says so.
 ↑↓ move   Enter go to it   o project, machine   Esc back            ? all keys
```

- **`For OWNER/NAME`** is about the project you came from: the open thread, the marked one, or a pull request. `o` has
  the other projects too. From nowhere in particular this part is missing. Its rows are the answer, not the settings:
  `Comments, reviews and merges` with the account that will really be used, `Pushes`, and `Issues from` only when a
  tracker is read.
- The foot says why it is this one: `The exception for judo-club says so.`, `It is the account of github.com.`, `A saved token counts before every account.` It says nothing about why when the reason does not fit to what T3 answered. Enter goes to exactly the row that decided it, so that it can be changed
  there.
- **Pushes are a row of their own, because T3 does not decide them.** Clone, fetch and push use Git's own access on
  that machine, an SSH key or what Git has saved, whatever account is chosen here. The row says which way, `over SSH`
  or `over HTTPS`, never a name, because nobody can know it before.
- **`Accounts` and `Issue trackers`** have a row for everything in use or broken: `✓`, `?` signed out or refused,
  name, behind it how many accounts and exceptions if there is more than one, the account at the edge. A tracker has one row for
  each account. A forge that is turned off keeps a dim row. What was never set up is one fold at the end that names
  what is in it.
- **Where you act it stands again.** The question before a merge always says it: `It goes out as judo-club.`
  T3 asks GitHub for the name, also for a saved token and for its app. Where the answer is missing, as with GitLab and
  the others, it is `with the saved token` or `with T3's app`, here and in every other place that would name the account. A review
  and a comment say `as judo-club` in the rule above the line, but only when that machine has more than one account
  for the forge. A thread's agent uses the same account; a changed one counts from its next turn with Claude and after
  a new start with the others, and the foot of the row says so after a change.

### A forge

```text
 GitHub   homelab-dev                                             2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   github.com
   Account                                                someone, as gh has it
   Used by T3                                                               yes

   Exceptions
▎  judo-club, all of it                                               judo-club
   Add exception

   What counts first
   Token                                                                   none
   T3's app                                                       not signed in
 ✓ gh                                                        someone, judo-club
   old-account                                     refused, sign in again there
   Token for another address





─────────────────────────────────────────────────────────────────── 1 exception
 For every repository of judo-club, unless one has its own.
 ↑↓ move   Enter change   x take away   o other   Esc back           ? all keys
```

- The settings page with the forge as its owner, `o` for another one. With several hosts each has its own heading;
  `Used by T3` turns one off. `Exceptions` is only there where the forge knows them and there are two accounts, or one
  is saved.
- **`Account`** is a pick: `as gh has it` first, then every account that is signed in, a refused one dim with the
  reason. The value names both, `someone, as gh has it`, so a change with `gh auth switch` is no surprise.
- **An exception** is one row, `judo-club, all of it` or `judo-club/scoreboard`, with its account. Enter picks the account, with the mark on the one it has now, `x` takes the exception away, `^Z` brings it back. `Add exception` is one pick of the owners and
  repositories of your projects, a typed `owner` or `owner/name` counts too, then the pick of the account. The
  narrower one wins: repository, owner, host.
- **`What counts first`** has a `✓` at what T3 uses for this host. The whole order: a saved token, an
  exception, T3's app where it reaches the repository, a variable such as `GH_TOKEN`, the account chosen for the host,
  the active one of `gh`. A variable also puts the exceptions out of use. What does not count is dim: `Account` and the
  exceptions with a token or a variable, only `Account` with the app. Its foot says what counts before it, `The token
  below counts before this.`, and the foot of the app says that exceptions come before it. All of it can still be changed. `GH_TOKEN` on the machine has a row only when it is set, and says that it can only
  be taken away there.
- **A token** is typed into the hidden field, with the pick "Where does the token come from?" as for every secret.
  `Type it` says beside it what the token must be allowed, and the last row, `Make one`, opens the page for it in the
  browser. The row then says `kept`, or the source; it is never shown again, not even its end. `x` asks: `Without it
  T3 uses someone from gh.` A token for another address is the row `Token for another address`, with the address
  first.
- **T3's app** opens the page Providers has for a sign-in, with link and code. Afterwards the row says `signed in`, and
  its form has `Let it into an organization` and `Take it back`, both in the browser, and `Sign out`. Where the app is
  not let in T3 uses the account above, so `For OWNER/NAME` names that one, and the foot says `T3's app is not let
  into judo-club.`
- A forge without a program of its own, such as Bitbucket, has its fields instead: `Email`, `API token`. Not
  installed, the only row is `gh is not on homelab-dev`, and a token if it takes one.

```text
 GitHub   homelab-dev                                             2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   github.com
   Account                                                someone, as gh has it
   Used by T3                                                               yes

   Exceptions
   judo-club, all of it                                               judo-club
   Add exception






 What is the exception for? ────────────────────────────────────────────────────
▎  someone                                                            all of it
   someone/lab-protocols                                         now as someone
   judo-club/scoreboard                                        now as judo-club
   judo-club/website                                           now as judo-club

──────────────────────────────────────────────────────────────────────── 4 of 4
 ❯ An owner, or owner/name
 Enter next   ↑↓ move   Esc back                                ^K all commands
```

### A tracker

```text
 Linear judo-club   homelab-dev                                   2 need you ^G
────────────────────────────────────────────────────────────────────────────────
   Account
   Signed in as                                              Someone, judo-club
   Another account

   What each project reads
▎  scoreboard                                                          SCO, WEB
   judo-club-site                                        from second-club: SITE
   lab-protocols                                                        nothing

   Disconnect judo-club









─────────────────────────────────────────────────────────────── 1 of 3 projects
 Issues of agents go to SCO, Scoreboard.
 ↑↓ move   Enter choose teams   x disconnect   Esc back              ? all keys
```

- Two parts: the account, and what each project reads. A project that reads from another account of the same tracker
  says so, `from second-club: WEB`, dim.
- **Enter on a project** is a pick with ticks of the teams, in Jira of the projects there. The first one ticked gets
  the issues that agents write, and says so at its right. To make another one the first, take the ticks off and begin
  with it. A project reads from one account at a time: the last row, `Read SCO, WEB`, says `it stops reading from
  second-club` and is what keeps the ticks. `Esc` changes nothing. No tick ends it.
- **Connecting** is Enter on a tracker in the fold, or `Another account`. A form: what the tracker needs, for Jira
  site and email, then the key in the hidden field, and a row `Make one` that opens its page in the browser. It is
  tried at once. A wrong one keeps the form open with the tracker's own words, everything but the key still there.
- A key that no longer works makes the row `?`, `key refused`, and Enter asks for a new one. The projects keep what
  they read.
- `x` disconnects and asks: `scoreboard reads no issues from Linear any more. Nothing is deleted there.`
- With access that may only read, or when T3 says that nothing can be changed here, the page says it once under its
  title, and the rows are dim but readable.

## The parts of the thread list

Decided on 2026-12-30, after the first use with two machines and 13 working threads. The part at the top had no
heading, and running and finished threads stood mixed in it, because pinned ones and those of a group keep their place
while they work.

```text
 Threads   homelab-dev, laptop                                    2 need you ^G
────────────────────────────────────────────────────────────────────────────────
 ▾ Pinned 3, 1 working
▎✓ Golden score timer drifts        Done              scoreboard @laptop    30m
 ● Restore the photo library        Working           homelab @homelab-dev   2h
   Notes for the club evening                         judo-club @homelab-…   4d

 ▾ Active 24, 1 working
   ▾ Release 0.3  3 threads, 1 working
 !   Add keyboard control           Pending Approval  scoreboard @laptop    11m
 $   Run the last checks            Running command   scoreboard @laptop    12m
     Write the changes down                           scoreboard @laptop     1h
 ? Which date format for the trai…  Awaiting Input    judo-club @homelab-…  19m
 ✗ Nightly backup check fails       Failed            homelab @homelab-dev  43m
   Move member list to server                         judo-club @homelab-…   2h
 ✓ Sort the photos of the camp      Done              homelab @homelab-dev   3h
   Order of the finals                                judo-club @homelab-…   5h
   Try the new display                                scoreboard @laptop     1d
   Rules for juniors                                  judo-club @homelab-…   2d
   ↓ 29 more

 15 working n ────────────────────────────────────────────────────── 40 threads
 scoreboard @laptop  Done  Opus 5.5  fix/golden-score
 ↑↓ move   Enter open   f filter   s settle   n p part   ^Q quit     ? all keys
```

- **Every part has a heading, in T3's own words and order:** `Pinned`, `Active`, `Working`, `Snoozed`, `Settled`. T3
  calls the second one Active in its guide and while a thread is dragged. "Yours" or "Needs you" would be wrong: it
  also holds what you have read long ago.
- **All five are the same thing,** a fold with its name and the number of its threads. Enter or a click closes and
  opens it, and it stays that way. `n` and `p` go from part to part, and are in the hints as soon as there are three.
- `Pinned` and `Active` are not there when they would be empty. `Working 0` stays an answer, but only when really no
  agent works.
- **Without headings:** the setting "Parts" on `none`, and the first screen when nothing is open. `by project` has
  `Pinned`, then the projects as parts of the same form.

**Why the numbers fit.** The rule counts every thread that works, wherever it stands. A part counts what stands in it,
and says behind it how many of those work: `Pinned 3, 1 working`, `Active 24, 1 working`. So 13, 1 and 1 are the 15 in
the rule, and nobody needs an explanation. `Working` itself has only its number. The words `1 working` are cyan
everywhere, the name and the number quiet; only the name `Working` is cyan too.

**A group** stands in from the parts: its triangle is above the titles, not in the column of the symbols, and the
titles of its threads two cells further in. So the end of a group can be seen, and the empty line below it goes. Its
line says `Release 0.3 3 threads, 1 working`, open or closed. As in T3, groups come before the other threads of
`Active`, and keep their threads while these work.

**A closed part or group hides nothing that waits:** it says `2 need you` first. If nobody waits it says what is new
instead, `1 failed` or `3 done`.

```text
 Threads   homelab-dev, laptop                                    2 need you ^G
────────────────────────────────────────────────────────────────────────────────
 ▸ Pinned 3, 1 working
 ▸ Active 24, 2 need you, 1 working

 ▾ Working 13
▎$ Watch the restore run            Running command   homelab @homelab-dev   5m
 ● Refactor the alert rules         Working           homelab @homelab-dev  12m
 ● Read the bracket from the PDF    Working           scoreboard @laptop    26m
 ● Count the points again           Working           scoreboard @laptop    31m
 ● Compress the old recordings      Working           homelab @homelab-dev  48m
   … 8 more rows

 ▸ Snoozed 4   ▸ Settled 431







 15 working ──────────────────────────────────────────────────────── 40 threads
 homelab @homelab-dev  Running command  Opus 5.5  main
 ↑↓ move   Enter open   f filter   s settle   n p part   ^Q quit     ? all keys
```

With 40 open threads that is the way to see what works at one look: Enter on `Active` once, and it stays closed. `^G`
still goes to the two that wait. Back in the list the mark is then on the heading of their part.

### Small, little and spoken

At 60 columns the headings are the same and the empty lines between the parts go. The state stays in words, the
project is in the foot. Several machines that do not fit are `2 machines`.

```text
 Threads   2 machines                         2 need you ^G
 ▾ Pinned 3, 1 working
▎✓ Golden score timer drifts          Done              30m
 ● Restore the photo library          Working            2h
   Notes for the club evening                            4d
 ▾ Active 24, 1 working
   ▾ Release 0.3  3 threads, 1 working
 !   Add keyboard control             Pending Approval  11m
 $   Run the last checks              Running command   12m
     Write the changes down                              1h
 ? Which date format for the traini…  Awaiting Input    19m
   ↓ 35 more
 15 working n ────────────────────────────────── 40 threads
 scoreboard @laptop  Done  Opus 5.5
 ↑↓ move   Enter open   f filter   n p part      ? all keys
```

With one machine, nothing pinned and no groups it is one heading more than before. It stays also then, because a
heading that only sometimes is there is what made somebody wonder:

```text
 Threads   laptop                             2 need you ^G
 ▾ Active 3
▎! Add keyboard control for penalti…  Pending Approval  11m
 ✓ Golden score timer drifts          Done              30m
   Move member list to server                            2h
 ▾ Working 2
 $ Watch the restore run              Running command    5m
 ● Refactor the alert rules           Working           12m
 ▸ Settled 61



 2 working ────────────────────────────────────── 5 threads
 scoreboard  Pending Approval  Opus 5.5
 ↑↓ move   Enter open   f filter   s settle      ? all keys
```

In plain mode a heading is one spoken line, the numbers with what they count, and whether it is open. A group says
that it is one.

```text
Threads, homelab-dev and laptop. 2 need you.
Pinned, 3 threads, 1 working, open
Done: Golden score timer drifts, scoreboard on laptop, 30m
Working: Restore the photo library, homelab on homelab-dev, 2h
Notes for the club evening, judo-club on homelab-dev, 4d
Active, 24 threads, 1 working, open
Group Release 0.3, 3 threads, 1 working, open
Pending Approval: Add keyboard control, scoreboard on laptop, 11m
```

The numbers in the headings and in the rule change all the time with 13 agents. In plain mode such a change alone is
no news, as with times that count on: the row is spoken when the mark comes to it, or when its part opens or closes.
Somebody who needs you is said as before.
