# What each terminal does

Measured on 2026-12-30 on the test box in the real programs, driven by pressed keys, with a German keyboard. The table is
generated: run `bun src/term/compat.ts --json FILE` in each terminal, then `bun src/term/compat-table.ts FOLDER`.
`compat` without options shows the answers live and lets you try each feature.

| Terminal                     | Shift+Enter      | Ctrl+Enter       | Esc         | Colours | Palette | Light and dark | Whole frames | Curly line | Links | Emoji groups | Copy over SSH       | Notification | Progress | Images |
| ---------------------------- | ---------------- | ---------------- | ----------- | ------- | ------- | -------------- | ------------ | ---------- | ----- | ------------ | ------------------- | ------------ | -------- | ------ |
| alacritty-0.13               | is Enter, use ^J | yes              | at once     | exact   | read    | on focus       | yes          | yes        | yes   | do not send  | OSC 52, unconfirmed | –            | –        | –      |
| alacritty-0.17               | yes              | yes              | at once     | exact   | read    | on focus       | yes          | yes        | yes   | do not send  | OSC 52, unconfirmed | –            | –        | –      |
| foot-1.16                    | yes              | yes              | at once     | exact   | read    | on focus       | yes          | straight   | yes   | whole        | OSC 52              | OSC 99       | –        | sixel  |
| ghostty-1.3                  | yes              | taken by it      | at once     | exact   | read    | at once        | yes          | yes        | yes   | whole        | OSC 52              | OSC 777      | yes      | kitty  |
| kitty-0.32                   | yes              | yes              | at once     | exact   | read    | on focus       | yes          | yes        | yes   | do not send  | OSC 52              | OSC 99       | –        | kitty  |
| kitty-0.51                   | yes              | yes              | at once     | exact   | read    | at once        | yes          | yes        | yes   | whole        | OSC 52              | OSC 99       | yes      | kitty  |
| linux-console-7.0            | is Enter, use ^J | is Enter, use ^S | after 40 ms | 16      | ours    | dark assumed   | not said     | straight   | –     | do not send  | –                   | –            | –        | –      |
| wezterm-20240203             | yes              | yes              | after 40 ms | exact   | read    | on focus       | yes          | yes        | yes   | whole        | OSC 52              | OSC 777      | –        | kitty  |
| xterm-390                    | yes              | yes              | after 40 ms | exact   | read    | on focus       | not said     | straight   | –     | do not send  | OSC 52, unconfirmed | –            | –        | –      |
| alacritty-0.17 + tmux-3.4    | is Enter, use ^J | is Enter, use ^S | after 40 ms | exact   | ours    | on focus       | not said     | yes        | –     | do not send  | tmux                | –            | –        | –      |
| alacritty-0.17 + tmux-3.5a   | is Enter, use ^J | is Enter, use ^S | after 40 ms | exact   | ours    | on focus       | not said     | yes        | –     | do not send  | tmux                | –            | –        | –      |
| alacritty-0.17 + tmux-3.8a   | is Enter, use ^J | is Enter, use ^S | after 40 ms | exact   | read    | at once        | yes          | yes        | yes   | do not send  | tmux                | –            | –        | –      |
| foot-1.16 + tmux-3.5a        | yes              | yes              | after 40 ms | exact   | ours    | on focus       | not said     | yes        | yes   | whole        | tmux                | OSC 99       | –        | sixel  |
| ghostty-1.3 + tmux-3.5a      | yes              | taken by it      | after 40 ms | exact   | ours    | on focus       | not said     | yes        | yes   | whole        | tmux                | OSC 777      | yes      | –      |
| ghostty-1.3 + tmux-3.8a      | yes              | taken by it      | after 40 ms | exact   | read    | at once        | yes          | yes        | yes   | whole        | tmux                | OSC 777      | yes      | –      |
| kitty-0.51 + tmux-3.5a       | is Enter, use ^J | is Enter, use ^S | after 40 ms | exact   | ours    | on focus       | not said     | yes        | yes   | whole        | tmux                | OSC 99       | yes      | –      |
| kitty-0.51 + tmux-3.8a       | is Enter, use ^J | is Enter, use ^S | after 40 ms | exact   | read    | at once        | yes          | yes        | yes   | whole        | tmux                | OSC 99       | yes      | –      |
| wezterm-20240203 + tmux-3.5a | yes              | yes              | after 40 ms | exact   | ours    | on focus       | not said     | yes        | yes   | do not send  | tmux                | OSC 777      | –        | sixel  |
| xterm-390 + tmux-3.5a        | yes              | yes              | after 40 ms | exact   | ours    | on focus       | not said     | yes        | yes   | do not send  | tmux                | –            | –        | –      |

`–` means that we do not offer it there. "not said" means that the terminal does not confirm whole frames. We mark them anyway.
"do not send" means that a family emoji would damage its row.

## Set-ups

- **Alacritty 0.17** ran with `TERM=xterm-256color`, as in Mathis's configuration, so it was recognised by its answers alone.
- **tmux 3.4 and 3.5a with Alacritty** ran with tmux's defaults. All other tmux rows had `allow-passthrough on`,
  `set-clipboard on`, `extended-keys on`, `focus-events on` and `terminal-features "*:extkeys:hyperlinks:usstyle:clipboard:RGB"`.
- **The Linux console** is a real one (kernel 7.0, virtual terminal 8) with a virtual keyboard.
- **WezTerm** is the last release, 20240203, with its defaults. **foot** ran inside Weston.

## Good to know

- **Shift+Enter in tmux** needs `extended-keys on`, the `extkeys` feature and a terminal that follows xterm's way. Kitty and
  Alacritty only know Kitty's way, so with them in tmux it always arrives as Enter. Alacritty before 0.16 does the same without
  tmux. `^J` works everywhere.
- **Keypad Enter in tmux** arrives as `^J`, a new line, with Alacritty and xterm. Nothing tells the two apart.
- **Taken by the terminal:** Ghostty keeps Ctrl+Enter and Shift+End, WezTerm keeps Alt+Enter, Alacritty keeps Ctrl+Shift+C and V.
- **Esc in tmux 3.4** waits half a second in tmux itself. `set -s escape-time 10` cures it. Newer versions have 10 ms.
- **Copying over SSH:** Alacritty copies but cannot say so. xterm ignores it unless `allowWindowOps` is on, also silently.
- **Notifications and progress in tmux** need `allow-passthrough on`.
- **Colours in tmux:** tmux takes exact colours and reduces them itself if the terminal outside has no `RGB` feature. Before 3.6 it
  does not give out the palette.
- **Images in tmux** land wherever tmux last left its cursor and stay after leaving, so we do not offer them. The image work can use
  Kitty's placeholder characters.
- **Titles:** Ghostty and WezTerm cannot put the old title back. We leave it empty, and they show their own.
- **The Linux console** loses modifiers on arrows and Enter, and has no mouse here.

## Not tried

iTerm2, Apple's Terminal, Windows Terminal, GNOME's VTE, Konsole, rxvt, mosh, GNU screen, and a real input method. For rxvt, mouse
reports of old terminals and input-method text there are written cases in `parser.test.ts`. iTerm2 is only recognised by its answers.
Drawing Sixel and iTerm2 images comes with the image work.
