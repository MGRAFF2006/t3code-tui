#!/usr/bin/env python3
"""loadstall.py NAME=CMD ... : types a letter every 60 ms from the first paint on while the connection layer loads.
Reports first paint, slowest and median echo in the first two seconds, when the thread list arrived, memory after 5 s."""
import sys, os, json, statistics as st, time, tempfile; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import bench, shlex, re
for spec in sys.argv[1:]:
    name, cmd = spec.split("=", 1); argv = shlex.split(cmd); env = {}
    while re.match(r"^[A-Z_0-9]+=", argv[0]): k, x = argv.pop(0).split("=", 1); env[k] = x
    P, W, M, A, R = [], [], [], [], []
    for i in range(9):
        log = tempfile.mktemp(); e = dict(env, FIX=os.path.abspath("fix/200.json"), RTLOG=log, T3_TOKEN_FILE=os.path.expanduser("~/t/trial/token")); c = bench.Client(argv, 120, 40, e); p = c.pump(b"Golden score", 20)
        lat = []; end = p + 2; j = 0
        while time.perf_counter() < end: k = c.key(bench.LETTERS[j % 20]); lat.append(k or 3000); c.pump(None, .03); c.write(b"\x7f"); c.pump(None, .03); j += 1
        c.pump(None, 3); m = c.mem(); c.close()
        if i == 0: continue
        P.append((p - c.t0) * 1e3); W.append(max(lat)); M.append(st.median(lat)); R.append(m); A += [int(open(log).read().split()[0])] if os.path.exists(log) else []
    print(json.dumps({"name": name, "paint_ms": round(st.median(P)), "slowest_echo_ms": round(st.median(W)), "median_echo_ms": round(st.median(M), 1), "threads_ms": round(st.median(A)) if A else None, "rss_mb": round(st.median(R))}), flush=True)
