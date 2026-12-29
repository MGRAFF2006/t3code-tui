# Look back at the first terminal client

Old code: branch `t3/t3-terminal-interface` at `249e2ea8` (2026-11-18 to 2026-11-25). It was run again on
2026-12-29 against a current T3 server with nine test threads, at 80x24, 120x40 and 160x45.

**Worth keeping.** `runtime/client.ts` shows how to drive `@t3tools/client-runtime` without React:
connections, shell and thread streams, commands, permissions. It still talks to a server six weeks newer.
Also useful as reference: draft storage, the send outbox, attachment uploads, the saved-credential store.
The moves of shared logic from `apps/web` into `client-runtime` are not taken over; upstream has moved on.

**What made it fail.**

- It copied the desktop screen by screen: drop-down captions, `Copy` and `Hide <` buttons, a side-chat tab bar,
  a views menu, hints in four places. At 80x24 about ten of 24 rows were left for the conversation.
- The information was thin where it mattered. Each thread took two rows, the second said only `RD`. Titles were cut
  without a mark. Everything finished was green, so nothing stood out. No age, no project.
- No focus rule. It was not visible where typing would go, and function keys (F2, F3, F4, F6) carried daily actions.
- Progress was counted in ledger rows (744) and proofs, not in use. Mathis had to find the everyday faults, about 25
  corrections in a week, and the one-line start failed on the first try (`vp: command not found`).
- Two files of 100 kB (`app.tsx`, `panel.tsx`) made parallel work collide.

**What is different now.** Design before building, from the moments of a day with T3 rather than from its screens.
One loop finished before the next feature starts. The checklist below runs before every build that reaches Mathis.
A design owner can stop a merge. Evidence is a recording from a real terminal, not a ledger. Rare cases go to
issues and never block a milestone.

## Checklist from Mathis's corrections

Every build is checked against this list. "Was" is what Mathis had to say last time.

| # | Rule | Was |
| --- | --- | --- |
| 1 | One command from any folder starts it. No checkout path, no unknown tool, no build step. | "where do i have to run that?", `vp` not found |
| 2 | On a machine that runs a T3 server it connects by itself, and stays connected after a restart. | "can you do all of it please" |
| 3 | It is a terminal app. Graphics are a bonus inside it, never the main surface. | "retain the tui in the grand scheme" |
| 4 | Things that need a browser have one clear action that opens the real browser. | browser panel, HTML replies |
| 5 | The thread list shows threads and nothing else. No view switcher above it. | "have only the threads on it" |
| 6 | The list is flat across projects by default. | "not project based sorting" |
| 7 | State is readable from colour and symbol together: working, done, needs input, woken, failed. | "color the threads according to their state" |
| 8 | Needs input is purple. Woken is yellow with a clock. A running terminal command is red. | three separate corrections |
| 9 | Words and states mean the same as in the desktop app. No label that needs explaining. | "What is missing work?" |
| 10 | Consecutive tool calls collapse into one line and open on demand. | first request after trying it |
| 11 | Tool calls can show when they ran and how long, by mouse and by keyboard. | "add the time to the tool calls" |
| 12 | Spacing and alignment are deliberate at every width. | "in many cases the spacing is bad" |
| 13 | Anything cut off or scrollable says so. | "you need to indicate that it continues" |
| 14 | A click never leaves text highlighted. Selecting text copies cleanly, without borders. | "highlighting issues when clicking" |
| 15 | Ctrl+A selects all in a text field. Usual editing keys work. | "can we make ctrl a work" |
| 16 | Search finds the same threads in the same order as the desktop app. | "search bar behaviour differs" |
| 17 | Every panel can be closed the way it was opened, and the way out is visible. | "how can i close the sidebar on the right" |
| 18 | The thread list can be hidden, and panel widths can be changed. | two requests |
| 19 | Light and dark follow the terminal, not the operating system, and can be fixed by choice. | two requests |
| 20 | Nerd Font icons when available, readable plain symbols when not. | "not break if not" |
