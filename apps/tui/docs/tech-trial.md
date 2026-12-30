# Technology trial

2026-12-29, on the test box (4 shared cores, x64). Same program in every candidate: 40 threads, a transcript of
200 or 2,000 messages, a text box, 200 tokens per second. Code, raw results and screenshots: `~/t/trial` on the box.
Scripts: [`bench/`](../bench). Weights, fixed before measuring: feel 35, control over protocols 30, upkeep and
testability 22, memory, CPU and traffic 8, install size 5.

## Recommendation

**Our own small cell renderer in TypeScript, shipped as a binary compiled with Bun, with client-runtime in a worker
thread.** Paint first, load the connection layer after. Keep the code free of Bun-only APIs so that it also runs on
Node 22 and 24. The lead over OpenTUI is narrow on a fast local terminal and clear on a slow link and in control.

| Weighted score, 0 to 10 (judgement) | Feel | Control | Upkeep | Memory | Size | Total |
| --- | --- | --- | --- | --- | --- | --- |
| **Own renderer** | 9 | 8 | 6 | 9 | 5 | **7.8** |
| OpenTUI 0.9.19, core API, own transcript | 8 | 7 | 7 | 6 | 4 | **7.1** |
| ratatui 0.30 with a Node process | 7 | 7 | 3 | 8 | 6 | **6.2** |
| Ink 8.0 | 4 | 4 | 6 | 3 | 8 | **4.6** |

## Numbers

120x40, 200 messages, values for 2,000 after the slash where they differ. Latency is median, p95, p99 while streaming.

| | Own, Bun binary | Own, Node 24 | OpenTUI, own transcript¹ | OpenTUI, its Markdown² | Ink, Node 24 | ratatui + Node |
| --- | --- | --- | --- | --- | --- | --- |
| First paint, warm (ms) | **17** / 23 | 56 / 59 | 60 / 95 | 453 / 1,265 | 188 / 229 | 81 / 78 |
| Usable, warm (ms) | **20** / 27 | 60 / 62 | 63 / 99 | 456 / 1,280 | 196 / 257 | 82 / 79 |
| First paint, cold (ms)³ | 123 / 145 | 107 / 92 | 282 / 374 | 586 / 1,629 | 330 / 482 | 126 / 173 |
| Key to output, pty (ms) | **1.0, 1.7, 3.0** | 1.6, 3.0, 10.7 | 1.4, 3.9, 7.0 | 3.0, 16.9, 18.6 | 9.2, 22.7, 28.8 | 0.9, 4.8, 27.3 |
| the same, 2,000 messages | 0.8, 1.4, 1.8 | 1.5, 2.8, 4.2 | 1.1, 3.6, 6.1 | 30, 112, 190 | 13, 33, 49 | 0.7, 2.5, 6.9 |
| Key to pixel, Alacritty (ms) | 9.5, 18, 24 | 9.4, 18, 28 | 10.1, 18, 23 | 12.5, 28, 52 | 21.5, 39, 68 | 17.9, 31, 44 |
| Key to output, 64 kB/s link (ms) | **8, 29, 63** | not run | 134, 276, 325 | not run | not run | 13, 62, 77 |
| Streaming / scrolling (kB/s) | **31** / 83 | 31 / 83 | 72 / 171 | 106 / 146 | 39 / not run⁴ | 54 / 118 |
| CPU streaming / idle (%) | 2.6 / 0 | 4.4 / 0 | 5.0 / 0.2 | 13 (77 at 2,000) / 0.2 | 25 / 0 | 2.8 / 0 |
| Memory idle, RSS (MB) | **28** / 30 | 55 / 61 | 51 / 54 | 108 / 307 | 95 / 93 | 54 / 67 |
| Paste of 100 kB (ms) | 13 | 17 | 12 | 21 | 90 | 8 |
| Broken states with / without sync⁵ | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | **16 / 24** | 0 / 0 |
| Program size (MB) | 163 | 0.01 + Node | 180 | 180 | 0.4 + Node | 0.7 + Node |

¹ Compiled binary, frame limit raised to 250; at the usual 60 its p95 in the pty is 16 ms. ² One Markdown element per
message in its scroll box. Solid gives about the same (428 ms, 1,223 ms). React was not run. ³ Files dropped from
the disk cache, but a running server kept Node 24 in memory. Node 22, really cold, needed 0.9 to 1.0 s. ⁴ Ink has
no mouse support. ⁵ Reads after which the unchanging thread list was damaged. In Ink the top left corner stays wrong on
screen. No candidate flickered in Alacritty.

**The connection layer costs more than any renderer.** Time until nine real threads arrived, and memory:

| client-runtime + contracts | Import (ms) | Threads there (ms) | RSS (MB) |
| --- | --- | --- | --- |
| Node 24, source files | 1,674 | 1,918 | 332 |
| Node 24, one 1.5 MB file / with compile cache | 382 / 300 | 609 / 535 | 146 / 125 |
| Node 22, with compile cache | 284 | 475 | 120 |
| Bun, bundle / compiled / compiled with bytecode | 226 / 240 / **118** | 400 / 417 / **208** | 84 / 91 / **89** |

Loaded on the main thread after the first paint, it blocks typing for 215 ms under Node and 81 ms under Bun. In a
worker thread the slowest key takes 8 and 7 ms. Everything together (Bun, worker): paint 18 ms, threads 332 ms, 99 MB.
It also needs `initializeGT()` from `gt-i18n` before it starts, which the old client did not have to do.

## The real program

2026-12-30, the committed program as `scripts/build` makes it, against a real server on a quiet box (4 cores, load 0.6)
with the replayed agent writing. 120x40, warm. Script: [`bench/program.py`](../bench/program.py), 300 keys per row.
Next to it `ui/measure.ts`: only the drawing layer with the same conversation, without a client.
Targets: first paint 40 ms, key to output 4 ms.

| | Program, 201 messages | Program, 2,001 | Drawing layer, 200 | Drawing layer, 2,000 |
| --- | --- | --- | --- | --- |
| First paint, median and p95 (ms) | 33, 55 | 28, 44 | 30, 53 | 39, 54 |
| Named thread readable (ms) | 553 | 392 | | |
| Key to output while streaming, median, p95, p99 (ms) | 1.8, 3.4, 4.3 | 1.7, 2.7, 3.5 | 1.2, 2.5, 3.2 | 1.0, 2.0, 4.0 |
| Key to output, idle, median, p95, p99 (ms) | 2.0, 3.5, 4.4 | 2.0, 4.0, 5.4 | | |
| CPU streaming / idle (%) | 2.8 / 2.1 | 3.8 / 1.8 | 3.2 / 0.2 | 5.9 / 0.2 |
| Memory idle / streaming, RSS (MB) | 133 / 158 | 132 / 156 | 37 / 52 | 40 / 53 |

Medians and the p95 of the keys meet the targets. **The p95 of the first paint does not** (44 to 55 ms), nor does the drawing
layer alone: it varies between runs by about as much as it misses, so most of it is starting the process.

- The first paint is the list of threads from the last visit. The first run had 41 and 45 ms, because one file of the whole program was
  read before anything was drawn. `splitting` in the build leaves pages, client and emulator for later.
- A thread named at the start waits for the connection (0.4 to 0.55 s), not for the drawing. Two runs, one each, so the
  difference between them says nothing about length.
- The idle CPU covers the first 14 seconds, in which the client still catches up. Later it is 0.3 to 0.6 %: Bun's garbage
  collector and the check of the database lock, each once a second. Nothing is written to the terminal while idle.
- The extra 95 MB over the drawing layer are the client in its worker, as measured above.

## A whole day

2026-12-30: does anything grow in a program that stays open, what does it cost when nobody looks, and is it slower than 0.2.0?

**142 minutes** on homelab-dev, a machine shared with other work: a real server with 200 threads in 40 projects, six of them with
replayed agents that write most of the time from minute 10 to 122. Nine programs in terminals of their own, sampled once a
minute from `/proc`. The server restarted at 30, 60 and 100, the network was gone from 45 to 49, the server away from 75 to 79.
Two of the programs also counted their objects and timers every five minutes, after a full collection.

**Nothing grows without end.** Per window, 0.2.0 before the slash, tui/next after it:

| | List | A long, finished thread | A thread at work |
| --- | --- | --- | --- |
| CPU under load (% of a core) | 2.2 / 2.0 | 2.5 / 2.2 | 4.6 / 5.3¹ |
| CPU while nothing happens (%) | 0.25 / 0.22 | 0.21 / 0.29 | 0.31 / 0.53¹ |
| Private memory under load, median (MB) | 109 / 117 | 117 / 129 | 185 / 180¹ |
| Private memory in the quiet at the end (MB) | 91 / 114 | 109 / 116 | 169 / 165¹ |
| Written to disk under load (KB/s) | 52 / 9.8 | 52 / 9.5 | 56 / 16 |
| Open files | 17 to 19 / 18 to 20 | 17 to 19 / 18 to 20 | 17 to 19 / 18 to 20 |

¹ With the counting built in, which costs a little itself.

- Heap of the list: 7.0 to 7.6 MB in the main thread, 28 to 35 MB in the worker, over the whole time. With a thread at work the worker
  goes from 38 to 55 MB along with the conversation, and is at 42 MB after the load.
- Timers: 2 to 5 in the main thread, 4 to 19 in the worker, 5 at the end. Most are those of client-runtime that let go of what nobody
  looks at after five minutes.
- **Nobody looks:** a window without the focus needs 4.8 % with the thread at work, one in a detached tmux 5.2 %, so as much as one
  in front. 3.1 % of it is the worker that takes in what the server sends, 0.6 to 0.9 % the main thread that draws. We leave it.
- Places opened and left 60 to 300 times, 17 of them, in memory: nothing stays behind.

**The list with 2,000 threads in 40 projects.** [`bench/list.ts`](../bench/list.ts), time of the best quarter in ms, on the test box:

| | 0.2.0 | tui/next before | after |
| --- | --- | --- | --- |
| Bar down | 1.2 | 2.9 | 0.9 |
| A change of one thread | 1.1 | 3.0 | 1.7 |
| the same with a filter | 8.7 | 7.4 | 2.4 |
| A letter in the filter | 1.7 | 3.6 | 1.5 |
| ^K and Esc | 6.1 | 10.7 | 8.0 |
| A letter in ^K | 2.1 | 4.8 | 2.6 |

With the built programs and a real server with 2,000 threads: the saved list is there after 107, 135 and 85 ms (median of nine starts on
the test box). Memory 20 s after the start differs more from start to start (172 to 263 MB) than between versions: medians 220 MB for
0.2.0, 223 before and 197 for tui/next of that evening, five starts each. While agents work, all three need about 13.5 % of a core,
10.5 of it in the worker, and write 372, 372 and 95 KB/s.

What was repaired:

- fbbc6b31865: every row of the list was made anew for each key and each change. Rows are kept while their thread stays the same.
- 7c664cdb3f8 and eab5e0ba315: the saved list and the saved state of a machine were written after every change, now once a minute.
- Tried and left out: keeping the rows in the worker as well. 21.9 and 21.8 % CPU, then 20.2 and 19.6 %: nothing to see.

So we are not slower than 0.2.0, except for ^K, by 2 ms, and for a change of one thread, by half a millisecond. With 2,000
threads the worker needed 10 % of a core, in 0.2.0 too. Most of that was the waste described next, found on the same evening.

**Thirteen agents at work**, two machines, 450 threads of which 400 are settled: what a battery pays. Before and after side by side
for five minutes with [`bench/day.py`](../bench/day.py), which says how to start it. CPU in % of a core, wake-ups per second in
brackets:

| | before | after |
| --- | --- | --- |
| List, in front | 4.9 (28) | 2.4 (15) |
| A thread at work, in front | 11.0 (55) | 8.6 (44) |
| the same without focus | 11.6 (57) | 7.1 (54) |
| the same in a detached tmux | 11.7 (77) | 6.5 (39) |

Against 0.2.3 (b38de226cc0) in a run of their own, with tui/next of 158258eb46d: list 4.2 and 1.9 %, a thread at work in front 9.0 and
8.3, without focus 8.7 and 5.4, detached 9.6 and 6.4. Written to disk 23 and 4 KB/s. Only the thread that draws the open conversation
needs more than in 0.2.3 while it is in front: 2.0 instead of 1.5 %.

- 4fce3f3a2f9: the list was made anew 320 times a minute and came out the same nearly every time. It asked whether a machine is live
  from a state that changes with every step of every agent. Now it is three or four times a minute.
- 158258eb46d: a window nobody sees changes an open thread every two seconds and counts no seconds. Not less, because a window
  without focus is often still in sight beside another one. A terminal that says nothing about focus counts as left after two minutes.
- What is left in the worker is reading what the server sends and T3's shared client code, in many small parts.
- T3's web client in Chromium 1200x800, without a screen, on the same evening: 9.1 % with its list, connected to only one of the two
  machines (7 of the 13 agents). Without graphics hardware its drawing is not comparable, but 7.1 % of it is the page itself.
- Compare only what ran side by side. The machine had other work, and the same program needed up to twice as much an hour later.

**An idea for after 0.3: let go of the open thread when nobody looks.** Not built. After some minutes without focus and without a key
the client would end its subscription of the open thread. Title, bell and counts come from the list anyway. The first focus or key
subscribes again.

- **What it saves:** at most the difference to a window with only the list: 3.5 to 4.6 points of a core of the 5.4 to 7.1 that such a
  window needs with 13 agents at work. The server is also spared sending it.
- **Catching up** does not take longer after a longer time. Let go beside 12 other agents and opened again from ^K after 2, 10, 30 and
  60 minutes, the newest state was there after 5.7, 4.7, 1.8 and 0.2 s. One try each on a busy machine, so read it as "up to six
  seconds". After 2 minutes the old state stood there first, for five seconds, after 10 minutes nothing for almost five. The program
  used 1.0 to 2.1 s of CPU in the 12 s after the key, where a thread at work needs about 1.0 s anyway. It pays after half a minute.
- **Against it:** we cannot tell a window nobody sees from one that somebody watches beside their editor, without a key for minutes.
  That one would stand still, which looks like an agent that hangs. It would have to say so, or it only fits where nobody can be
  looking, such as a tmux session without a client, and that we would have to ask tmux for.
- The first key would meet an old state. An approval that was answered meanwhile must not be answered again, so keys that act would
  have to wait for the new state.
- Whoever read far up loses that place: earlier pages are only kept for five minutes.
- To look at before building it: whether requests of subagents, which an open thread keeps loaded, still call from the list alone.

## Protocols

| | Own | OpenTUI | Ink | ratatui |
| --- | --- | --- | --- | --- |
| Asking the terminal, Kitty keyboard, sync, OSC 10/11, paste | tried | built in | keyboard, sync, paste | keyboard, sync, paste; no answers to own queries |
| Kitty images | tried in kitty, Ghostty | built in, tried | by hand | extra crate |
| Sixel, iTerm2 images | ours to write | Sixel and blocks; no iTerm2 | by hand | extra crate |
| OSC 8, 52, 9/99/777, mode 2031 | ours to write | built in | by hand | by hand |
| Modes 2027, 2048, pixel mouse | detection tried | 2027 and pixels; no 2048 found | no | by hand |
| tmux | runs; pass-through ours to write | detects it, passes through; block image kept stale text | runs | runs |
| Restore after INT, TERM, HUP | yes | yes | yes | no, ours to write |
| Real cursor in the text box in every frame | yes | yes | yes | yes |
| Headless tests | any virtual terminal | very good: own test renderer, keys, mouse | basic | test backend |

Nobody can restore after SIGKILL or a native crash; that needs a small parent process or `reset`. CJK, flags, umlauts
and combining marks were right everywhere we looked (own and OpenTUI, in Alacritty, kitty and Ghostty). Family emoji go
wrong in both on kitty 0.32: ours loses one letter, OpenTUI the rest of the line. Real IME input, real SSH, macOS and
iTerm2 were **not** tested; the slow link was simulated.

Dropped early: **Silvery** needs Node 24 and is nine months old, **Rezi** has had no release since a June beta.
**OpenTUI under Node** needs Node 26.4 or later; under 26.15 it works (paint 169 ms), under 24 it does not start.
**ratatui** gains nothing measurable, since the TypeScript process stays, and adds a language and a protocol between them.

## Strongest arguments against it

1. **We own everything OpenTUI already has.** The trial renderer is 100 lines and lacks a real editor (undo,
   selection), mouse selection, highlighting, tables, Sixel and block images, and per-terminal widths. The trial met such
   traps within an hour: the image query set the tmux window title, and Ghostty showed no image until it had an id.
2. **OpenTUI is healthy and close.** 36 releases in 90 days, 12 open issues, used by OpenCode, and Effect has a package for it.
   With our own transcript drawing it types as fast locally. Against it: the API changed between 0.8.4 and
   0.9 (the Markdown hook, the style constructor), a native crash is open (#2338), and two people wrote most of it.

Switch to OpenTUI if the editor and selection are not solid at the end of the first milestone. To keep that cheap, layout
and state must only use a narrow drawing interface: put text, set cursor, send sequence.

## Take from OpenTUI

Its list of start-up queries and the tmux detection, half-block images as the fallback, the shape of its test renderer
(send keys, wait for a frame, compare text), its rules for half-finished Markdown while streaming, and its
text box key list as a checklist.

## Install

`curl -fsSL <url>/install.sh | sh` picks the platform, checks a checksum and puts one file in `~/.local/bin`. Nothing else
is needed on the target: the binary ran with an empty environment and no Node or Bun on the path. It is 171 MB on
disk and about 62 MB as `.xz`. Build `bun-linux-x64-baseline` as well if a machine lacks AVX2. The installer and the macOS
build do not exist yet. Fallback with the same code: a 0.5 MB compressed bundle for Node 22 and later.
