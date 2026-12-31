# Test box

Builds, tests and terminal runs happen on a Boat box, or on homelab-dev as said below. `~/.cache/tui-box/b 'cmd'` runs a
command there (ssh, IPv4). Copy with `scp -F ~/.cache/tui-box/ssh_config` or `rsync -e 'ssh -F ~/.cache/tui-box/ssh_config'`,
host name `tuibox`.

- `~/w/next` is a checkout of current upstream, installed. `~/w/old` is the old client, installed and built.
- Put `~/.local/share/vite-plus/bin` and `~/.bun/bin` on PATH for `vp` and `bun`.
- A disposable T3 server with test data runs in tmux session `srv-a` on port 7600, base dir `~/srv/a`.
  `~/bin/srv NAME PORT` starts another one, `~/bin/seed.sh ~/srv/NAME` fills it with nine threads
  (add the `devReplay` provider block to its `settings.json` first, copy it from `~/srv/a`).
- `cd ~/w/next/apps/server && node src/bin.ts pair --base-dir ~/srv/a` prints a pairing link. It is single use.
- `~/bin/shot OUT.png COLSxROWS alacritty|kitty|ghostty|xterm "command" "script"` runs a command in a real terminal
  and takes screenshots. Script lines: `key ctrl+k`, `type text`, `sleep 1`, `shot name`, `click X Y`, `move X Y`.
- The box is shared by several agents (8 cores, 16 GB, about 7 GB of it taken by Boat itself). Use your own directory under
  `~/t/<name>`, your own server and port, no repo-wide checks, and stop what you started.
- **At most two heavy jobs at a time: `~/bin/one COMMAND...`.** Whole test runs, builds and `scripts/smoke` go through it; it waits
  for a place and for enough memory. Long tries by hand or by script with one server do not belong in it. Test runs of one or two files do not need it. On 2026-12-30 at 10:29 three at once used up the memory, and
  the servers and tmux sessions of everybody ended.
- `apps/tui/scripts/box-sync NAME` copies this checkout's `apps/tui` into an installed worktree `~/t/NAME` on the box.
  Check there with `cd ~/t/NAME && node_modules/.bin/effect-tsgo vp check apps/tui` (format, lint, types) and `vp test run apps/tui/src/...`.
- **Before every release, after the smoke test:** connecting a machine over SSH, on a machine as people have them (another
  person behind a real sshd whose shell greets with JSON, Tailscale serving https, T3 installed, from source, and installed or
  started after a yes). It needs about three minutes, starts on the box, and ends with 1 when a try failed:
  `~/bin/one ~/t/NAME/apps/tui/scripts/ssh-rehearsal PROGRAM --server ~/w/next/apps/server`
  A failure says what the page of the machine, the https in front of T3 and T3's log know. It needs Bun 1.5: `/usr/local/bin/bun`
  on the critic box is 1.3, where no WebSocket gets through the script's https, so put `~/.bun/bin` in front of PATH there.
  On 2026-12-30 two releases could not connect a machine with Tailscale, because every try had been without one.
- **A try by hand starts with `apps/tui/scripts/window FOLDER [PROGRAM]` and with nothing else.** It opens the client in a tmux of
  its own, with FOLDER as its home, an empty environment and only the server in `FOLDER/.t3` (or `--server BASE_DIR`), and
  prints how to press keys, read the screen and end it. It refuses `~/.t3` and port 3773. An agent's shell carries
  `T3CODE_HOME=~/.t3`, and tmux hands that on: on 2026-12-31 a test window signed in to Mathis's own server that way.
- Commit with `~/.cache/tui-box/gc --no-verify -m "..." -- <only your own paths>`. It sets the author without touching Git
  config. Never `git add -A`, never stash, never push; the lead pushes.
- Start scripts by their full path, never through a wildcard, and only from your own scratchpad. `/tmp/claude-1000` holds the
  scratch folders of every session on this machine; one agent ran another session's script that way.
- **`tui-build` stops every evening at 22:15** and whenever nothing runs there; the lead starts it again for a film, a release or a
  critic. Everything else runs on homelab-dev.
- **Where things run (since 2026-12-30, 15:00).** Boat hours are scarce. `tui-critic` runs only while a critic works: nobody else
  uses it. Builds, tests and disposable servers run on `tui-build` or on homelab-dev, there every big job (whole test runs,
  builds, smoke) through `~/.local/bin/heavy COMMAND`, in a folder of your own that you remove afterwards. Mathis's running T3
  servers and `~/.t3/userdata` stay untouched, your servers have their own base folder and port, and short, cheap turns
  with a real Claude or Codex are allowed since 2026-12-30: on a small test server of your own, the cheapest models, one after the
  other, no tokens in logs, everything removed afterwards. Say in the report how many it were.
- **On homelab-dev** the small program in front needs `clang`: put `/usr/lib/llvm-19/bin` on PATH. The tests need Node 24.22 or newer,
  otherwise five about emoji fail.
- **Two branches.** New work goes to `tui/next` (this checkout). `tui/release-0.2` is what the next 0.2.x is built from: only the
  lead puts repairs there, by cherry-pick. So keep every repair in a commit of its own and say its hash.
- **Nothing is copied back from the box by hand, by rsync or by a script of your own.** That silently undid other people's work
  three times. Format with `apps/tui/scripts/box-fmt NAME FILE...` (your own files only); it refuses a file that changed here
  meanwhile. Stored screens: renew them on the box, look at the difference, then bring back only those test files with
  `box-fmt` or by writing them here. Before every commit read `git diff --cached`: every line must be yours.
