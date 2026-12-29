#!/bin/bash
# alacritty.sh NAME ENV... CMD : key to pixel latency and flicker in a real Alacritty under Xvfb, 120x40, streaming.
# Runs on the test box in ~/t/trial. Build the probe first: cc -O2 bench/xlat.c -lX11 -lXtst -o bench/xlat
cd ~/t/trial; n=$1; shift; export DISPLAY=:$((RANDOM%4000+100)) LIBGL_ALWAYS_SOFTWARE=1 FIX=$HOME/t/trial/fix/200.json STREAM=${STREAM-1}
Xvfb $DISPLAY -screen 0 1400x1000x24 >/dev/null 2>&1 & XP=$!; sleep 1
alacritty -o 'font.normal.family="JetBrains Mono"' -o font.size=11 -o window.dimensions.columns=120 -o window.dimensions.lines=40 -o 'cursor.style.blinking="Never"' -e env "$@" >/tmp/al.log 2>&1 & TP=$!
sleep 4; w=$(xdotool search --onlyvisible --name '.*' | tail -1); xdotool windowfocus $w; eval $(xdotool getwindowgeometry --shell $w); cw=$((WIDTH/120)); ch=$((HEIGHT/40))
echo "$n latency $(bench/xlat latency $((X+32*cw)) $((Y+37*ch+2)) $((cw*6)) $((ch-2)) 300)"
echo "$n flicker $(bench/xlat flicker $X $Y $((cw*28)) $((ch*39)) 6)"
kill $TP $XP 2>/dev/null; wait 2>/dev/null
