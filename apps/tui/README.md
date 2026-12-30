# Noname

**Unofficial. Not affiliated with, endorsed by or maintained by T3 Tools, Inc.**

Your T3 Code threads in a terminal: read along while agents work, answer what they ask, look at their changes, open files and
shells, and start the next task, all with the keyboard. It talks to a T3 Code server that you already have, on this computer or
on another one. It is a personal fork of T3 Code.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/MGRAFF2006/t3code-tui/published/apps/tui/scripts/install.sh | sh
```

For Linux with glibc, on x64 or arm64. There is no version for macOS or Windows yet. It goes to `~/.local/bin/noname` and a
hidden folder beside it. `noname update` brings the newest version and leaves settings, drafts and unsent messages as they are.
`noname --uninstall` takes it away again. The files are not signed: as with every `curl | sh`, you trust GitHub, its HTTPS and
this repository. The checksums only find a damaged download.

**It was called `t3-tui` until 0.2.3.** `t3-tui update` brings this version, and both names start it then. Settings, drafts and
sign-ins stay, in the folders where they are.

## The first start

`noname` opens your threads, and `noname .` begins one in the project of a folder. To look around without a server,
`noname --fake` shows made-up ones.

- **T3 Code runs on this computer:** it signs in by itself.
- **Your work is on another machine:** choose “Another machine” on the first page, or press `a` in the list. The machines of
  your SSH settings stand there, and `user@host` works too. It uses the T3 Code that runs there. If none runs, it asks before
  it starts or installs one. That one then goes on running, and is started again when you connect later.
  The connection goes through SSH, or directly where that machine offers https.
- **There is no SSH to it:** run `t3 pair` on that machine and paste the link, or start with `noname --pair LINK`.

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

## Scripts, links and your desktop

These do one thing, print it and end:

```sh
noname list                                                  # your threads and what they need
noname list --json | jq 'map(select(.needsYou)) | length'    # a number for a status bar
id=$(noname new "Update the dependencies")                   # in the project of this folder, or --in PROJECT
git diff | noname send "$id" -                               # - reads the text from the standard input
noname run "Nightly check"                                   # a scheduled task, now
```

`new`, `send` and `run` start an agent, which can cost money. `new` prints the ID of its thread, `send` takes an ID or a whole
title. Everything else is said on the error output, also which machine did not answer. The exit code is 1 when something did
not work, and 2 when the command was written wrong. Scripts should read `--json`: names can have spaces.

`noname LINK` opens the link of a thread, a prompt or a pairing. A prompt is only put into the box, and a pairing asks first.
On a Linux desktop `Ctrl+K` “This computer” puts Noname into the menu and lets `t3code://` links open here. For a key of your
desktop use `noname --window`, which opens a terminal of its own. `TERMINAL` says which one.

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
- **Colours of your own** are made and shared in T3 Code in the browser. Those T3 Code brings along are in the settings, “Colours”.
- **It speaks English only.**
- **Notifications on your phone** come from T3 Code's own app.

## What it sends, and to whom

- **To your T3 Code servers:** what you do here. They pass it to the agents you have set up there.
- **To GitHub:** once a day a question for the newest version, without anything about you. “Look for new versions” in the settings
  turns it off. The page of a machine also asks there which T3 Code is the newest.
- **To nobody else.** There are no usage statistics and no device number. A T3 Code server may report that a terminal client was
  connected. Its own telemetry setting decides that.

Sign-ins, settings, drafts and saved threads lie on this computer, readable only by you: `~/.config/noname`,
`~/.local/state/noname` and `~/.cache/noname`. Who had it under its old name has them in folders named `t3-tui`.

## More

- `noname --help` lists what can stand behind the command, and “Settings” in `Ctrl+K` what can be changed.
- `noname --plain` writes text for screen readers. It was tried with the log of Orca, not yet by a person who uses one.
- [What was tried, and how](docs/progress-check.md), with what is missing.

## For builders

[docs/design.md](docs/design.md) and [docs/design-areas.md](docs/design-areas.md) decide how it behaves,
[docs/architecture.md](docs/architecture.md) how it is built, [src/app/README.md](src/app/README.md) how to add a page.
T3's own packages do the talking to the server, so [an upstream update](docs/upstream.md) stays small.

MIT, like T3 Code. `noname --licenses` prints the notices of everything inside.
