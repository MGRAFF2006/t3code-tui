#!/usr/bin/env python3
"""crash.py NAME=CMD ... : is the terminal restored (main screen, cursor, mouse, paste, keyboard) after each way to die?"""
import sys, os, signal, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import bench, shlex, re
WANT = {"screen": b"\x1b[?1049l", "cursor": b"\x1b[?25h", "mouse": b"\x1b[?1000l", "paste": b"\x1b[?2004l", "keyboard": b"\x1b[<"}
for spec in sys.argv[1:]:
    name, cmd = spec.split("=", 1); argv = shlex.split(cmd); env = {}; out = {"name": name}
    while re.match(r"^[A-Z_0-9]+=", argv[0]): k, x = argv.pop(0).split("=", 1); env[k] = x
    for sig in ("SIGINT", "SIGTERM", "SIGHUP", "SIGSEGV", "SIGKILL"):
        c = bench.Client(argv, 120, 40, dict(env, FIX=os.path.abspath("fix/200.json"))); c.pump(b"Golden", 10); c.pump(None, 1); n = len(c.buf); os.kill(c.p.pid, getattr(signal, sig)); c.pump(None, 1.5); d = bytes(c.buf[n:])
        miss = [k for k, v in WANT.items() if v not in d]; out[sig] = "restored" if not miss else "missing " + ",".join(miss); c.close()
    print(json.dumps(out))
