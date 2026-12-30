# T3 Code in the terminal

A keyboard-driven client for a T3 Code server: your threads with their live state, conversations while they stream, approvals
and questions, diffs with Git, files, shells and pull requests. It is part of a personal fork and not made by the T3 Code team.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/MGRAFF2006/t3code-tui/tui/next/apps/tui/scripts/install.sh | sh
```

Linux with glibc, x64 or arm64. It goes to `~/.local/bin/t3-tui` and a hidden folder beside it; nothing else is needed.
`t3-tui update` brings the newest version, `t3-tui --uninstall` takes it away again. The files are not signed: as with every
`curl | sh`, you trust GitHub, its HTTPS and this repository, and the checksums only find a damaged download.

## Start

```sh
t3-tui
```

On a machine that runs a T3 server it signs in by itself. For another machine run `t3 pair` there and then
`t3-tui --pair LINK` here. `t3-tui --fake` shows made-up threads, to look around without a server.

`t3-tui .` begins a thread in the project of a folder. `t3-tui LINK` opens the link of a thread, a prompt or a pairing.

## Scripts, status bars and keys of your desktop

These do one thing, print it and end. With them goes everything that a shell can start:

```sh
t3-tui list                            # your threads and what they need
t3-tui list --json | jq 'map(select(.needsYou)) | length'   # a number for a status bar
t3-tui new "Update the dependencies"   # in the project of this folder, or --in PROJECT
git diff | t3-tui new --in scoreboard -
t3-tui send "Timer drifts" "Go on"
t3-tui run "Nightly check"             # a scheduled task, now
```

They print the thread's ID, say the rest on the error output and end with 1 when something did not work. For a key of your
desktop, let it run `t3-tui --window`, which opens a terminal of its own; `TERMINAL` names yours. `Ctrl+K`, "This computer"
puts T3 Code into the menu of programs and lets `t3code://` links open here.

## The few things to know

- **If you see the cursor, letters are text. If you don't, letters are commands.**
- `Esc` goes one step back and never stops or discards anything. `Enter` goes in. `Tab` switches between reading and writing.
- `Ctrl+G` goes to the next thread that needs you. `Ctrl+K` finds every thread, message and command, with its key.
- An approval is `y` or `n`. A question is a number.
- While the agent works, `Enter` queues your message and `Ctrl+S` steers with it. `Ctrl+C` twice stops.
- `Ctrl+D` changes, `Ctrl+P` files, `Ctrl+T` a shell (and out again), `Ctrl+O` model and permissions, `Ctrl+N` new thread.
- `?` shows all keys of the place you are in. `Ctrl+Q` quits; agents keep running.

Settings are in `Ctrl+K`, "Settings", and in `~/.config/t3-tui/settings.json`.

## Good to know

- `pdftotext` (from poppler) and `ffmpeg` are optional: with them the words of a PDF and pictures other than PNG show in here.
- Dictating needs `parecord`, `pw-record` or `arecord`, reading aloud `mpv`, `ffplay` or `mpg123`. On macOS sox or ffmpeg records.
- Inside tmux with Alacritty or kitty, Shift+Enter arrives as Enter. Use `Ctrl+J` for a new line.
- The terminal client sends no usage statistics and no device id. On its own it contacts only your T3 servers and GitHub, to
  look for new versions. What a T3 server reports about its use, including that a terminal client was connected, is decided by
  that server's own telemetry setting.
- What works in which terminal: [docs/terminals.md](docs/terminals.md). What is finished and what is missing: [PROGRESS.md](PROGRESS.md).

## For builders

[docs/design.md](docs/design.md) and [docs/design-areas.md](docs/design-areas.md) decide how it behaves,
[docs/architecture.md](docs/architecture.md) how it is built, [src/app/README.md](src/app/README.md) how to add a page.
T3's own packages do the talking to the server, so [an upstream update](docs/upstream.md) stays small.

MIT, like T3 Code. `t3-tui --licenses` prints the notices of everything inside.
