# Pages and actions

The shell (`shell/`) owns the screen, the keys and the page stack. An area brings a folder with its page and its actions
and one line in [areas.ts](areas.ts). Nothing else has to change.

**An action** ([types.ts](types.ts), `Action`) is one entry of the table. Its key, its hint, `?`, `m` and Ctrl+K come
from that entry.

- `name` puts it into Ctrl+K under its desktop name, `on` puts it into `m` for that kind of marked thing.
- `where` lists the places its keys work in. Letters never work while the cursor is on the screen.
- `when` returns false if it has nothing to do here, or a sentence saying why it cannot run now.
- The common keys (arrows, Enter, `n` `p`, `c`, `f`, Tab) are in the table already. A page only fills in `moves`.
- This program is `NAME` or `COMMAND` from `src/name.ts` in every text. “T3 Code” is only the server and T3's own apps.

**A page** (`Page`) is an object that is asked again for every frame. `app.push(page)` opens it on top, `Esc` closes it and
returns to the same row and scroll. Lists use `ui/blocks/list.ts`, text uses `ui/blocks/reading.ts`; both keep their
state as plain data in the page. `place: "wide"` is for diff, file and terminal. `place: "beside"` stands beside where there is room
and is an ordinary page elsewhere. `app.pushBeside` shows a page there and leaves the keys where they are.

**A program inside a page** (`shell`, see `terminal/`) has everything between title and hints. While somebody types in it
every event goes to it first, and only what it hands back reaches the action table.

**Commands that come and go** (`Area.more`), such as those of the project, stand in Ctrl+K without being in the table.

**Sheets** open with `app.open({ kind: "choose" | "pick" | "form" | "ask" | "text" })`.

**Results:** `app.act(work, { say, undo })` waits for a result, says it for 4 seconds or until the next key and gives
Ctrl+Z its step. A failure stays until a key is pressed, with Ctrl+R to try again. `app.busy(words, work)` shows work
that takes time.

## What opens after a wait

Only `await` carries the key, everything called back belongs to no key, and what says neither fails in a test and opens
for the person.

- **After an `await`** nothing has to be said ([works.ts](shell/works.ts)). What opens stands in front of somebody who is
  still where they were. Whoever went on gets “… came late” and `^R`.
- **Called back** is what a signal, a timer or a frame runs. If it is the answer to the key that set it up, wrap it:
  `signal.subscribe(asAnswer(look))` ([origin.ts](../origin.ts)). It then counts as after an `await`.
- **`app.anyway(run)`** is for what looks itself whether it may come, or has to come whatever the person does, such as a
  question of SSH.
- **Neither of them** throws in every test that runs into it. In the program it opens, because keeping back what somebody
  waits for is worse, and `last-crash.txt` says where.

## What the shell expects of the conversation page

- `places()` is `CONVERSATION_PLACES` for where the keys are. Settle and snooze work in `read`, editing keys in `write`,
  and `conversation` is for what works in all of them.
- `line()` always returns the box, `focused` only while the keys are in it.
- `back()` goes from the box or a request to the conversation. There it returns false, and the shell goes to the list.
- `dock()` shows a request above the box. It never takes the keys while somebody writes.
- `drawn()` runs after every frame that showed the page. `shown()` and `hidden()` also follow the focus of the terminal.
- `close()` ends the thread handle. The draft is safe without it.
