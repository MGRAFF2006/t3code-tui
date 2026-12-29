# Mock screens

Real terminal output for the design in [design.md](../docs/design.md). Fixed content, nothing is interactive.

    node screens.mjs thread 80x24            # print one screen, in a terminal of that size
    node screens.mjs list 80x24 nordic nerd  # theme: dark light nordic ansi16 mono; symbols: plain nerd ascii
    node screens.mjs --all                   # every screen that belongs to the design
    ./render.sh OUTDIR                       # on the test box: screenshot all of them
