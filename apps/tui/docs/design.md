# Terminal client: interaction design

The design owner reviews every build against this page and can stop a merge. Screens: [mocks](../mocks/README.md). Everything
beyond threads is built from the blocks in [design-areas.md](design-areas.md).

## A day with T3, in keystrokes (`^G` means Ctrl+G)

| Moment | What happens | Keys |
| --- | --- | --- |
| Who needs me? | `3 need you ^G` is always at the top right, also in the list. The terminal title says `(3) T3 Code`. | 0 |
| Go there | `^G` opens the next thread waiting for you, then those with news (failed, done, woke). | 1 |
| What happened? | The thread opens at "New since you left", with the answer in full and the work behind it folded. | 0 to 2 |
| Answer | `y` `n` for an approval (`a` and Enter: this session), `1` to `9` for a question. | 1, session 2 |
| Answer in words | `Tab`, text, Enter. In an approval this declines and sends, but `y`, `yes` or `n` alone answer it. | 2 + text |
| Say the next thing | The box is ready when a thread opens. | text + 1 |
| Steer, or queue | Enter does your default (queue), `^S` does the other one. | text + 1 |
| Stop | `^C` twice, from the box or the conversation. The first press names what will stop. | 2 |
| Look at the diff | `^D`. `n` `p` for files, `i` comments on a line. | 1 |
| Finished with it | `Esc` `s` settles it and goes to the next that needs you or has news, else to the list. Snooze is `Esc` `z` and a number for how long. `^Z` undoes both. | 2, snooze 3 |
| Start something new | `^N`, text, Enter. Project and model are those of the open thread, permissions those of the project. | 2 + text |
| Find an old thread | `^K`, a few letters, Enter. `^K` Enter alone is the previous thread. | 2 + text |

## What we take from other programs

Claude Code's agent list: the row says who waits, a number answers. lazygit: hints belong to the place you are in, and a key
that cannot work now says why. Helix, yazi, k9s: letters are commands when you are not typing, and the foot of the list
describes the row. fzf: one matching box for everything, in a line that never moves.

## The focus rule

> **If you see the cursor, letters are text. If you don't, letters are commands.**

- A thread is three places in a row: **list, conversation, box**. `Esc` goes one place back, `Enter` goes in, `Tab` switches
  between conversation and box. This holds at every size. In the list, `Esc` only clears a filter. Opening a thread always puts
  the keys into its box, or its request, also when it was open before.
- One exception: a row of a form that is for words, such as the message of a commit, takes them at once. The first letter or a
  paste opens its line and goes in there. A paste on any other row says that nothing was pasted.
- `Esc` never stops, sends, answers or discards anything. A draft stays in its box.
- **What somebody typed is never lost,** in the box or anywhere else: a comment on a line, a commit message, a title, a
  reason, a form. It is written down while they type, so a look at something else, `^Q` and a crash all leave it. It stands
  there again at the same place. A page says how many comments are not finished, and `^K` "Comments not finished" also reaches
  those whose lines are gone. A form that was left has "Start over". Never kept: secrets, codes, and links that work once.
- The cursor is only ever in the line above the hints. It is a steady bar, so it does not cover the first letter, and the
  terminal gets its own shape back on leaving. Filter, find, menus and custom answers all use that line. The draft steps aside
  and comes back.
- Everything that asks you for something (approval, question, menu, keys, `@` `$` `/` suggestions) opens as a **sheet** directly
  above that line. A sheet keeps its height while you type.
- The accent colour marks where the keys go, and nothing else: the `❯` of the box, or the bar at the left of a row.
- A request **never takes the focus while you are in the box**, empty or not. It appears above, and `Tab` goes to it. It has the
  focus only when you open a thread that already waits. The one exception is a secret: it takes the cursor from an empty box,
  and nothing typed in the box is sent while it is open, so a password never ends up in the chat.
- **Keys must be meant for what you see.** A request takes no key for its first 0.3 s, the next in line for 0.8 s, and is drawn
  dim until then, as always when its keys do nothing. A word never answers: a letter counts only if no other follows within 0.2
  s, and a letter that is no answer locks the answers until one second passes without a key. Enter in the box does nothing if a
  request appeared less than a second ago, and says so.

## Where the keys go, and words typed in the wrong place

Decided on 2026-12-30. The rule above is right, but it is not enough. Two people who had looked at the screen settled
a thread and quit the program with words that were meant as text. Others type on without looking. So the place shows
itself more clearly, and a word never does anything.

### The thick line

**Where letters are text the rule above the cursor is thick and in the accent colour. Everywhere else every rule is
thin, and the line has no `❯`.** In front of your own messages it stays. The shell already has it under its title. Now the box has it, and every filter, menu
and one-line field.

```text
 Golden score timer drifts after a pause   scoreboard             2 need you ^G
────────────────────────────────────────────────────────────────────────────────







 ▸ Worked for 16s                                                         19:29

   The drift came from restarting the interval on every resume. Each restart
   dropped the part of a second that had already passed.

   - `Timer` now stores the deadline and derives the rest from it.
   - Pausing keeps the exact remainder in milliseconds.

   All 48 tests pass.

 ± 1 file changed during this turn  +1 −1                               ^D diff

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ Opus 5.5, Supervised
 ❯ Ask anything. @ files, $ skills, / commands
 Enter send   ^J new line   Esc read   ^D diff   ^O options     ^K all commands
```

```text
 Golden score timer drifts after a pause   scoreboard             2 need you ^G
────────────────────────────────────────────────────────────────────────────────







 ▸ Worked for 16s                                                         19:29

▎  The drift came from restarting the interval on every resume. Each restart
▎  dropped the part of a second that had already passed.
▎
▎  - `Timer` now stores the deadline and derives the rest from it.
▎  - Pausing keeps the exact remainder in milliseconds.
▎
▎  All 48 tests pass.

 ± 1 file changed during this turn  +1 −1                               ^D diff

────────────────────────────────────────────────────────── Opus 5.5, Supervised
   Tab to write
 ↑↓ move   c copy   s settle   Tab write   Esc threads               ? all keys
```

- While the keys are elsewhere the box has no prompt and no invitation, only `Tab to write`, quiet. A draft stands
  there quiet, without `❯`. Beside the list in a wide window it is the same, and there `Tab` leads to it too.
- It costs no row. In ASCII the thick line is `=`, without colours it is bold. In plain mode the last line says
  `Writing` or `Commands`, as before.
- A filter that is kept shows itself as thin, with its word in the rule and without a cursor. Above while it is typed,
  below when it is kept:

```text
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 3 of 40 
 ❯ timer
 Enter open   ↑↓ move   Tab keep the filter   Esc clear         ^K all commands

 Filter timer ───────────────────────────────────────────────────────── 3 of 40 
 scoreboard  Done  Opus 5.5  fix/golden-score
 ↑↓ move   Enter open   f filter   s settle   Esc clear              ? all keys
```

### A word does nothing

Every letter that **changes, copies or leaves something** (`s` `z` `u` `r` `v` `x` `e` `c` `b` `t` `w` `+` `-`) waits
0.4 s before it acts. Half of all people take longer than a quarter of a second from one letter to the next. If
another letter, a sign or Space comes in that time neither of them does anything, because that is how a word begins.

- **At once, as before:** everything that only moves or shows (`j` `k` `n` `p` `g` `G` Space `a` `?`), and what opens
  a line to type in (`f` `/` `i`), because what follows is text there. `m` waits, and `o` where it opens a menu,
  because Enter there does something: `merge` and Enter gave a thread a new name. The same letter can be of either
  kind: `a` opens all tool calls at once while reading, but in the list it connects a machine and waits.
  Enter right after that one is part of a word, because it would take the first machine.
- **No wait on purpose:** the same letter again, `j`, an arrow, Enter, `Esc` or a Ctrl key after such a letter means
  it, after `v` also `k`, and then it acts at once. So `s` `s` and `v` `j` `v` `j` are as quick as today. What came
  before such a letter does not count: `j` `s` and `g` `j` `s` typed fast are three commands and no word. While it
  waits its hint is bold, so the key is seen to have arrived.
- **A letter that means nothing here** begins a word too, also when it is typed slowly. This is the rule that requests
  already have.
- **A line that a letter opened, and in which Enter sends or posts something** (`i` for a comment on a pull request or
  an issue, for an answer to a workflow, or from the terminal into the message), wants one pause of a second since
  that letter. Without it the first Enter does nothing and says `Enter again posts this`, or `sends`. So `i think so`
  and Enter stands in the line, for nobody else to read. Whoever came there with `Tab` or Enter is not asked, and a
  note on a line of a diff or a file posts nothing and is kept at once.
- **From then on** letters, digits, signs, Space and Enter do nothing until one second passes without a key. The same
  holds after a waiting letter that led to another thread, as `s` does: what is typed on was meant for the one before,
  and never answers or sends there. Nothing is settled, sent, answered or opened.
- **The words are not lost.** The last line says so and names the one key that uses them: `Tab` while reading, `^N` in
  the list. In a wide window with a thread open beside the list it names both, `Tab` for the box in sight first. They
  come into the box, the cursor behind them, and nothing is sent. Every other key drops them. `^C` only
  drops them, so `^C` `^C` after a word does not quit or stop anything.

Decided for the version after 0.3, not built yet: `m` no longer waits.

- `m` opens at once on every page, and what follows is its filter.
- **Enter needs one pause of a second since `m`,** as in a line that `i` opened. Without it the first Enter runs nothing
  and names what it would: `Enter again runs “Commit”`. So `mcomm` and two Enters is the quick way, and `merge` and
  Enter gives no thread a new name.
- **If nothing in the menu matches what was typed on without a pause, it was a word:** the menu closes, and the usual
  line offers all of it, the `m` too: `Nothing done: letters are commands. Tab writes “mach weiter”`. After a pause the
  menu stays and says `Nothing matches`, as today. The same for `o` where it opens a list to choose from. What it costs:
  a sentence with `m` shows the menu for two or three letters before it goes away.

```text
 Golden score timer drifts after a pause   scoreboard             2 need you ^G
────────────────────────────────────────────────────────────────────────────────







 ▸ Worked for 16s                                                         19:29

▎  The drift came from restarting the interval on every resume. Each restart
▎  dropped the part of a second that had already passed.
▎
▎  - `Timer` now stores the deadline and derives the rest from it.
▎  - Pausing keeps the exact remainder in milliseconds.
▎
▎  All 48 tests pass.

 ± 1 file changed during this turn  +1 −1                               ^D diff

────────────────────────────────────────────────────────── Opus 5.5, Supervised
   Tab to write
 Nothing done: letters are commands. Tab writes “Scoreboard shows the wrong na…”
```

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
 Nothing done: letters are commands. ^N writes
 “Scoreboard shows the wrong names” to a new agent
```

It holds on every page. Where neither a box nor `^N` fits, such as in the settings, the line only says `Nothing done:
letters are commands.` A request keeps what it has: its letters wait up to 0.7 s, because an answer cannot be taken
back, and words go into the box by themselves, because there they are an answer in words. An Enter that comes less
than a second after them sends nothing and says `Enter again sends this`.

**What it costs:** 0.4 s for each change that is not followed by a move, and nothing for moving, reading, filtering
and menus. vim waits a full second where a key could be the beginning of a longer one, lazygit does not wait but asks
before what cannot be undone. One case is left: somebody who types so slowly that the first letter stands alone
settles a thread. The next letter stops it there, and `^Z` brings the thread back.

**Weighed and not taken:** words that go into the box by themselves. In a wide list the box belongs to another thread
than the bar, `Enter` at the end of the sentence would send it there, and people who use the letters on purpose would
find text where they gave commands. Words that filter the list, or a first letter that is taken back afterwards:
clever, and hard to explain.

### Smaller decisions of the same day

- **A request while you write:** its letters and numbers are dim, and the hints say `Tab answer`. An empty box has `y
  Enter allow` in them too, because that works.
- **`@src` with its list open:** Enter takes the row, also for `$`, and does not send. One exception: a file, skill,
  thread, issue, project or model typed in full that is the only match is meant, so `see @README.md` and Enter sends,
  with the file as a piece like one that was taken from the list. A folder, or a name with which others begin too, is
  always taken. The hint says which of the two Enter does, `Enter send` or `Enter take`. Whoever moved the bar in the
  list means its row. While the list is still being looked for nobody knows whether it is the only match: Enter then
  waits for the answer and does not guess. `Esc` closes the list, then Enter sends.
- **`/` in a request** opens the box with `/` in it, so `/side` can be typed. `^F` finds there. While reading, `/`
  still finds.
- **At the start** the bar is on the first thread of the list, and the list is at its top. Who waits says the title,
  and `^G` goes there. After that the bar stands on the thread you come from, however it was opened.
- **`^O`:** Enter takes a row and closes, as today. `Tab` takes it and stays, with the filter empty again, so project
  and model are one round. In the list it opens the options of the marked thread and names it in its title. A Ctrl key
  that cannot work somewhere always says why.
- **Sent off with `^S`:** the line says `Started. It is the first one under Working.` The bar goes there when you come
  to the list.
- **A single answer in the box,** `1`, `y` or `no`, answers as long as its question stands, also after a restart. The
  rule says it before Enter: `Enter answers: ISO, sorts well`.
- **Declined is no fault:** `You declined the edit of src/math.ts`, quiet and without `✗`. The same for a command,
  `You declined pnpm db:reset`.
- **`^T`:** in the shell the first one takes the keys back, a second one leaves it. So the key that led in leads out,
  and Enter types again. `i` puts the marked rows into the message and goes there, with the cursor behind them.

## Layout: title, conversation, status rule, box, hints

| Size | Thread list | Conversation | Diff |
| --- | --- | --- | --- |
| 60x15 | full screen | full width, no rule under the title, 11 rows | full screen |
| 80x24 | full screen, with state in words and project | full width, 19 rows | full screen |
| from 110 columns | at the side, 42 wide: symbol, title, age | the rest | instead of list and conversation |
| from 160 columns | at the side, 56 wide: also project | at most 108 wide, centred | beside it, the list narrows to 38 |

- Space runs out in this order: margins, diff beside the text, thread list, project column, model name, hints from the right.
  The box grows to a third of the height, then scrolls. Below 40x10 the screen only says how much room it needs.
- The width of the list does not depend on whether a thread is open. The empty pane says the marked title in full.
- In the list `+` and `-` change its width and `w` hides or shows it. Hiding it puts the keys into the page beside it. When
  hidden, `Esc` still reaches it full screen.
- The newest line sits directly above the box, also in a short thread. While you read further up nothing moves.
- `↑ 16 lines` and `↓ 4 more` in the rules say that something continues. Without a rule under the title (60x15) `↑ 16 lines`
  stands in the status rule in place of the model. Cut text ends in `…`. A page title is never cut for what stands at its right.

## Keys

Tested on 2026-12-29 in Alacritty with Mathis's own config, plain Alacritty, xterm and tmux.

| Everywhere | | Conversation and diff (no cursor) | |
| --- | --- | --- | --- |
| `^G` | next that needs you | `↑` `↓`, `j` `k` | move; a long message scrolls first |
| `^K` | threads and commands | `Enter` | open or close, or go into a subagent |
| `^N` | new thread | `n` `p` | next, previous message of yours; in the diff, file |
| `^D` | diff, and back | `Space`, `PgUp` `PgDn` | page; PgUp and PgDn also work from the box |
| `^O` | model, effort, permissions, mode | `g` `G`, `Home` `End` | start, latest |
| `^F` | find, also `/` without a cursor | `c` | copy; `a` opens all tool calls |
| `^C` `^C` | stop; in the list or when idle, quit | `e` | edit from here, on your message |
| `^Q` | quit, agents keep running | `b` | open in the browser, for what needs one |
| `^P` `^T` | files, terminal | `m` `x` `v` | actions, remove, tick |
| `^Z` `^R` | undo here, with a cursor only in the text; go on (retry, resume, reconnect) | `s` `z` `?` | settle, snooze, all keys (also `F1`) |

- **List:** `↑` `↓` `Enter`, `f` filter, `s` settle, `z` snooze, `u` read or unread, `r` rename, `v` ticks several.
- **Box:** Enter sends, `^J` new line, `^A` selects all. Shift+arrows select; `^C` copies and `^X` cuts a selection. `^V`
  pastes, `^U` and `^W` delete to the start and by word, `^E` or End goes to the end. `↑` at the start brings back sent
  messages. While nothing runs `^S` puts the draft aside, and in an empty box it brings it back. While messages are queued an
  empty box with `^S` sends the first one now. With the Kitty protocol, Shift+Enter (new line) and Ctrl+Enter (`^S`) also work.
- **Never the only way:** `^B` and Ctrl+Space (tmux), `^L` (does not arrive with Mathis's Alacritty config), Alt+Enter (xterm
  takes it), F-keys, `[ ] { } \ / @` on a German keyboard. If `^A` is the tmux prefix, "Select all" is also in `^K`.
- **Esc over SSH:** no Alt+letter is ever used. `Esc` followed quickly by a letter arrives as Alt+letter and is read as `Esc`,
  then the letter.
- `^C` `^C`: the second press only does what the first one announced. If the turn ended meanwhile, it does nothing.
- An approval starts with no choice marked, so a stray Enter approves nothing. `y` is always approve once and `n` decline; both
  act immediately. `a` this session and `p` this project last longer, so they only mark their row and Enter confirms. This holds
  whatever order and wording the provider sends. Other choices have no letter and are reached with `↓` and Enter. A number
  answers a single question at once, also typed in the box with Enter; with several it moves on and Enter sends at the end.
  Where more than one choice is allowed, numbers switch them on and off.
- The hints tell the two kinds apart: `y n answer   a then Enter`, with `p` too `a p then Enter`. Once such a row is
  marked they say what Enter does, `Enter allow for this session`.
- `s` asks first while a subagent or background work still runs, because it would go on out of sight.
- **Undo belongs to its page.** What was done to a thread can be taken back in the list and in every conversation, everything
  else only on the page where it was done. It names what it took back: `Settle of “Refactor the alert rules” undone.`

## The mouse

A click on a row does what Enter does there, in every list and every sheet, and a click on a fold opens or closes it. One
exception: where Enter changes something at once, without a page, a form or a question in between (a switch, a favourite,
bringing back an archived thread, taking over a session), the first click only marks the row and the second does it. The
second click counts only when the list had the keys already and the bar stood on that row, so a click that brings the keys
over never changes anything, also not on the row that was marked before. In a sheet a click on an answer does what its
letter does: `y` and `n` act, answers that last longer (`a`, `p`) are only marked and Enter confirms. In a conversation, a
file or a diff a click only marks, because those are for reading and for marking text.

So a list asks each row, not the page: in the settings a row that opens a pick or a form takes one click, a switch two.
Opening something in the browser or copying is no change in this sense, one click.

## The look

- **Grid:** column 1 bar, 2 symbol, 3 empty, text from column 4, one free column at the right. One empty row between blocks,
  never two. Times and durations form right-aligned columns. No boxes: rules only.
- **We never paint the background,** so the user's theme and transparency stay. Exceptions: the marked row, changed lines in a
  diff, selected text.
- **Neutrals** are mixed from the terminal's own text and background colour: secondary text at contrast 4.6 or more, rules
  quieter. **A state colour** comes from the terminal's palette if it still means the same there, otherwise it is ours. In
  Mathis's Nordic theme cyan is a green, so "Working" would look like "Done".
- 16 colours: the palette as it is, faint secondary text, marked row reversed. `NO_COLOR`: bold, faint and reversed. Light or
  dark follows the terminal and can be fixed.

| State (words from the desktop [en.json](../../web/src/i18n/translations/en.json)) | Plain | Colour | Title |
| --- | --- | --- | --- |
| Awaiting Input, Pending Approval, Plan Ready, Needs you | `?` `!` `≡` `?` | purple | bold |
| Failed | `✗` | red | bold |
| Woke, Limited, Interrupted | `◷` `▲` `◌` | yellow | bold |
| Done, unread | `✓` | green | bold |
| Working | `●` | cyan | quiet |
| Running command | `$` | red | quiet |
| Waiting, Paused, Draft, Offline, already read | `◌` `◌` `✎` `○`, none | none | quiet |

Bold means "look here". Nerd Font icons replace the symbols one for one, in the same cell. A terminal cannot tell us its font,
so plain is the default. Once, when the first list is there, a choose sheet shows both samples and asks. `Esc` keeps plain, and
it never asks again. Without UTF-8 everything falls back to ASCII.

**Paused** is a stopped thread with a message still queued, in the list and in the conversation. **Interrupted** is one whose
turn a restart of T3 ended; it goes no further until somebody writes. A settled thread is always
quiet, whatever its last state was. In a list where waiting rows are out of sight the fold says so: `↓ 8 more, 2 need you`.

### Code

Decided on 2026-12-31, against an earlier "grey only": whoever reads changes all day needs more than grey to find
their way. Two hues, and no third.

| Kind of word | Colour |
| --- | --- |
| Keywords, with `null`, `true`, `false` | cool: a pale slate blue |
| Strings and numbers, the values | warm: a pale sand |
| Comments | quiet text, italic |
| Names, types, calls, signs, all else | plain text |

- **Two, because names are what one reads.** They stay plain text, so the eye goes to them and to the values. Blue
  against sand is also the one pair that people with red-green weakness tell apart as well as everybody else.
- **Quieter than what means something.** In OKLCH the hues are 262 and 60 with a chroma of 0.075, half of the accent
  and the states. They are never bold and never on a sign, a title or a row outside of code. `Inline code` in a
  sentence stays plain text.
- **Mixed for the terminal at hand,** not taken from its palette, whose colours are states here. The lightness is the
  one that has the contrast to the ground: the middle, as a ratio, between that of quiet text (4.6) and that of plain
  text, a fifth lower on a light ground, and the warm one 1.15 times higher than the cool one. On ours that gives
  `#94afde` and `#dfb08a` on dark, `#425984` and `#6f4623` on light, on Nordic `#a2bded` and `#f0c099`. A T3 theme
  changes nothing about them.
- **On the ground of a changed line,** of the marked row and in both pairs of change colours they have 4.5 at least,
  or what plain text has there if that is less, as in Solarized. Quiet text on a changed line, such as a comment, is
  raised to 4.5 as well. Line numbers have no ground, and the heading of a hunk is no line of code. What a search found
  and what is selected is plain text on its ground. The sign `+` or `-` keeps its colour, and the ground stays the only thing that
  says added or removed.
- **256 colours:** the nearest one of the colour cube, never of the greys, or the cool one would be lost on light.
  **16 colours, no colours, or a terminal that does not say what its ground is:** as before, keywords and comments
  faint. Its few colours are all taken by states.
- **Diffs** have it on every line, also on those that did not change. The old and the new side are read each for
  itself, so that a string or a comment over several lines which only one side has does not colour the other. What
  began above a hunk is not there, so it is told from what ends further down: a comment by its end or its stars, a long
  string by what stands around its closing quote. Where that says nothing certain, the side stays plain.
- It costs nothing one could feel: only rows in sight are read, a finished line is never read again, and a line of
  more than 2000 characters stays plain.

## Conversation

- **Your message:** `❯` and bold, time at the right. **Agent text:** plain. Inline code keeps its backticks.
- **A finished turn** is your message, `▸ Worked for 2m 31s   14:05` and the last answer in full. Everything in between is in
  the fold. This is T3's own fold with T3's words ("You stopped after 16s"), and it is what you see on return: what you asked,
  what came out, what changed. Enter opens it in place, `a` opens it with all its tool calls. "New since you left" stands above
  the first visible line that is newer than your last visit, never inside a fold, and never while you are watching. Every return
  to a thread with news goes there, whether it was still open, came from the cache or was opened with `^K`. A stopped turn is
  open and ends in `You stopped after 16s`.
- **While it works** there is no fold. Each group of tool calls, thinking included, is one line with time and duration, and only
  the running one is open. When the turn ends it folds, unless you are reading in it.
- **Turn end:** `± 2 files changed during this turn +42 −11`. Enter opens that turn's diff. Checkpoints have no row; `e` uses
  them.
- **Tasks** and **subagents** are one line that opens. A failed subagent stays in sight when the turn folds. **A finished plan**
  opens a sheet: `1` implement, `2` implement in a new thread, or `Tab` and say what to change. **Errors** say what happened and
  what to do next. An answered question is one line, the question and your answer. While a request is open, its own row is not
  shown a second time in the conversation.
- **Tables** have no outer lines. A table that is too wide becomes one small list per row. Code wraps, marked `↪`.
- **Copying:** `c` copies the source text of the block. Mouse selection copies text without bar, symbol or time and joins
  wrapped lines. A click never leaves anything marked. Everything also reaches the clipboard over SSH (OSC 52).

## The box

- While the agent works the hints read `Enter queue ^S steer`; a setting swaps them. Queued messages wait at the end of the
  conversation, dim, marked `queued`. On one of them Enter sends it now, `e` edits it, `x` removes it and `Shift+↑` `↓` move it.
  Bringing back a removed one never starts the agent.
- **After Stop the queue waits:** `Paused. 2 queued messages wait` in yellow. `^R` or a new message starts it again.
- **During an approval** Enter declines it and then sends your text, `^S` queues the text and leaves the approval open. The
  status rule says so while you type: `Enter declines this and sends your message`. Text begun **before** the approval came
  keeps its old Enter, until you have been to the request with `Tab`. A subagent's approval stands in its parent too, with its
  name; words in the parent's box go to the parent and decline nothing. Offline it fails, and says that nothing was declined and
  your text is still in the box.
- **Words that sound like a yes** (`ok`, `yes please`, `go ahead`, `ja mach das`: one of a short list at the start,
  four words at most) allow nothing, and the first Enter does not decline either. The rule says it while one types,
  `Enter does nothing yet: only y, yes or ja allows`, and after that Enter `Nothing done: only y, yes or ja allows.
  Enter again declines and sends this`. The sentence names words and not keys, because with a cursor `y` is a letter.
  The next Enter counts after 0.3 s. `ok but use the copy instead` is longer and goes as ever, and so does a no in
  words, because declining and sending is what it means.
- `^O` is one flat list of model, effort, permissions and mode, filtered by typing: `^O` `son` Enter. The status rule names
  model and permissions, and other options only if they are not the usual ones.
- `@` files, `$` skills, `/` commands, as on the desktop. A command typed in full runs with Enter; an unknown one is sent as
  text, and the rule says so. A pasted image becomes `[foto.png]`. Every thread keeps its draft through quitting and crashes.

## Feedback

- **Sending:** the message appears at once. In place of its time stands `sending`, `not sent yet` (offline, goes out by itself),
  `not sent` with the reason below (refused), or `not confirmed` (it may have arrived). On the last two Enter sends it again,
  which can never send it twice, and `x` discards it. If it may have left, it goes once the server answers.
- **Offline:** the status rule says so in yellow. You can read and write. Approvals and answers are not kept for later, because
  the question may be gone. Their keys say so.
- **The server restarts or updates while you read:** nothing on the page moves or closes. The status rule says `homelab is
  updating to 0.1.19`, then `Back` for 4 seconds. If the versions no longer fit it says which side to update, and how; the
  thread stays readable.
- **Loading** shows nothing for 0.3 s, then a still "Loading". Old content stays until the new content is there.
- **Nothing spins.** Only the seconds in the status rule move. Streaming redraws only what changed, at most 10 times a second.
- Results ("Settled. ^Z undoes") replace the hints for 4 seconds, or until you go to another place. A failure may take three
  rows. After an undo the marked row is the one it brought back. A terminal bell for "needs you" can be switched on.

## Hints

- A hint says what the key does right now and agrees with the status rule: `Enter decline and send`, not `Enter queue`.
- The last line shows up to seven keys for the place you are in, the most useful first. The way out is always there. `?` opens
  the keys sheet. It lists every key of the place, those of the page before the general ones. One that cannot work now is dim,
  without the reason. In the box `?` is text, so `^K` stands there instead.
- `^K` lists every command with its key at the right. What does something comes before settings, what cannot be done now last.
  It leads to a setting and never changes one. After you run one that has a key, the hint line shows it once.

## Rejected

- **Copying the desktop layout, a tab bar, borders around panes:** they cost rows and say nothing.
- **Vim-style modes with a name:** the cursor and the thick line show it. **Two rows per thread:** the foot of the list has it.
- **Numbers for approvals:** the third choice is "decline" with one provider and "always allow" with another.
- **Coloured inline code:** it competed with the one accent. **Tinted messages:** they break transparent terminals.
