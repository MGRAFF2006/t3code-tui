#!/usr/bin/env bash
# render.sh OUTDIR [FILTER] - screenshots every mock in a real terminal, on the test box (see ../docs/box.md).
set -u
here=$(cd "$(dirname "$0")" && pwd)
out=$(realpath -m "$1"); filter=${2:-.}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$out" "$work/alacritty"
# ~/bin/shot fixes the font. These screens use the one Mathis has.
sed "s/JetBrains Mono/MesloLGS Nerd Font Mono/g" ~/bin/shot > "$work/shot"; chmod +x "$work/shot"
shoot() { # name size theme symbols terminal
  local bg='#101114' fg='#e4e6eb'
  case $3 in light) bg='#fcfcfd'; fg='#202127';; nordic) bg='#2e3440'; fg='#d8dee9';; esac
  printf '[window]\npadding = { x = 8, y = 8 }\n[cursor]\nstyle = { shape = "Beam" }\n[colors.primary]\nbackground = "%s"\nforeground = "%s"\n' "$bg" "$fg" > "$work/alacritty/alacritty.toml"
  local png; png="$out/$1-$2-$3-$4$([ "$5" = alacritty ] || echo "-$5").png"
  for _ in 1 2 3; do
    XDG_CONFIG_HOME=$work "$work/shot" "$png" "$2" "$5" "node $here/screens.mjs $1 $2 $3 $4; sleep 20" "sleep 1" < /dev/null
    # The whole 2600x1700 screen means the window was not up in time.
    file "$png" | grep -q "2600 x 1700" || break
  done
}
{ node "$here/screens.mjs" --all | sed 's/$/ alacritty/'
  echo "thread 80x24 dark plain kitty"; echo "list 80x24 dark plain kitty"
  echo "thread 80x24 ansi16 plain xterm"; echo "list 80x24 ansi16 plain xterm"; } | grep -E -- "$filter" |
  while read -r n s t y app; do shoot "$n" "$s" "$t" "$y" "$app"; done
