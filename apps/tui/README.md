# T3 Code in the terminal

Your T3 Code threads in a terminal: read along while agents work, answer what they ask, look at their changes, open files and
shells, and start the next task, all with the keyboard. It talks to a T3 Code server that you already have, on this computer or
on another one. It is part of a personal fork and not made by the T3 Code team.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/MGRAFF2006/t3code-tui/tui/next/apps/tui/scripts/install.sh | sh
```

For Linux with glibc, on x64 or arm64. There is no version for macOS or Windows yet. It goes to `~/.local/bin/t3-tui` and a
hidden folder beside it. `t3-tui update` brings the newest version and leaves settings, drafts and unsent messages as they are.
`t3-tui --uninstall` takes it away again. The files are not signed: as with every `curl | sh`, you trust GitHub, its HTTPS and
this repository. The checksums only find a damaged download.

## The first start

`t3-tui` opens your threads, and `t3-tui .` begins one in the project of a folder. To look around without a server,
`t3-tui --fake` shows made-up ones.

- **T3 Code runs on this computer:** it signs in by itself.
- **Your work is on another machine:** choose “Another machine” on the first page, or press `a` in the list. The machines of
  your SSH settings stand there, and `user@host` works too. It uses the T3 Code that runs there. If there is none, it asks
  before it starts or installs one.
- **There is no SSH to it:** run `t3 pair` on that machine and paste the link, or start with `t3-tui --pair LINK`.

It remembers the machine. What you have opened can be read without a connection, and what you send then goes out later.

## Ten keys

**If you see the cursor, letters are text. If you do not, letters are commands.**

| Key | What it does |
| --- | --- |
| `Enter` | opens, sends, chooses |
| `Esc` | goes one step back, and never stops or discards anything |
| `Tab` | changes between reading and writing |
| `Ctrl+K` | finds every thread and every command, and shows its key |
| `Ctrl+G` | goes to the next thread that needs you |
| `Ctrl+N` | starts a thread |
| `Ctrl+O` | changes the model, how hard it thinks, and what it may do without asking |
| `Ctrl+C` twice | stops the agent |
| `Ctrl+D` | shows the changes |
| `?` | shows all keys of the place you are in |

An approval is `y` or `n`, a question is a number. While the agent works, `Enter` puts your message in line and `Ctrl+S` gives it
to the agent at once. `Ctrl+Q` quits, and the agents go on. Everything else is in `Ctrl+K`.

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

## What needs another program

All of it is optional, and the page says so when one is missing.

- **PDF:** `pdftotext` (from poppler) shows the words.
- **Pictures:** kitty, Ghostty, WezTerm and foot can show them. `ffmpeg` is needed for others than PNG.
- **Dictating:** `parecord`, `pw-record` or `arecord`. **Reading aloud:** `mpv`, `ffplay` or `mpg123`. A machine with T3 Code turns
  speech into text and back, with a model of its own or a service you set up there.

Shift+Enter makes a new line in most terminals, `Ctrl+J` in all of them. [What each terminal can do](docs/terminals.md).

## What it does not do

- **A browser or a phone the agent uses** can be steered and photographed here. To watch it live or to touch it, `Ctrl+K` “Open
  this in T3 Code's browser view” leads to T3 Code in the browser.
- **Films, sound and pages an agent has drawn** open in the browser. Over SSH the link is copied instead.
- **Themes of your own** are made and shared in T3 Code in the browser. Those T3 Code brings along are in the settings, “Colours”.
- **It speaks English only.**
- **Notifications on your phone** come from T3 Code's own app.

## What it sends, and to whom

- **To your T3 Code servers:** what you do here. They pass it to the agents you have set up there.
- **To GitHub:** once a day a question for the newest version, without anything about you. “Look for new versions” in the settings
  turns it off. The page of a machine also asks there which T3 Code is the newest.
- **To nobody else.** There are no usage statistics and no device number. A T3 Code server may report that a terminal client was
  connected. Its own telemetry setting decides that.

Sign-ins, settings, drafts and saved threads lie on this computer, readable only by you: `~/.config/t3-tui`,
`~/.local/state/t3-tui` and `~/.cache/t3-tui`.

## More

- `t3-tui --help` lists what can stand behind the command, and “Settings” in `Ctrl+K` what can be changed.
- `t3-tui --plain` writes text for screen readers. It was tried with the log of Orca, not yet by a person who uses one.
- [What was tried, and how](docs/progress-check.md), with what is missing.

## For builders

[docs/design.md](docs/design.md) and [docs/design-areas.md](docs/design-areas.md) decide how it behaves,
[docs/architecture.md](docs/architecture.md) how it is built, [src/app/README.md](src/app/README.md) how to add a page.
T3's own packages do the talking to the server, so [an upstream update](docs/upstream.md) stays small.

MIT, like T3 Code. `t3-tui --licenses` prints the notices of everything inside.
