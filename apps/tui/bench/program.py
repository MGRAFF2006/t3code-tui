#!/usr/bin/env python3
"""Measures the built program against a server that has one thread called "Golden score ...". Uses the pty of bench.py.

  program.py PROGRAM HOME THREAD [--pair LINK] [--runs 15] [--keys 200] [--turn "COMMAND that starts a streaming turn"]

HOME holds the settings and the cache of the program. --pair connects it the first time. Prints one JSON object: first
paint of the list, first paint of the thread and the first typed letter there, idle, and keys while a turn streams.
"""
import argparse, json, os, random, statistics as st, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench import Client, LETTERS, pct

a = argparse.ArgumentParser(); a.add_argument("program"); a.add_argument("home"); a.add_argument("thread"); a.add_argument("--pair"); a.add_argument("--turn")
a.add_argument("--runs", type=int, default=15); a.add_argument("--keys", type=int, default=200); o = a.parse_args()
env = {"HOME": o.home, "XDG_CONFIG_HOME": f"{o.home}/.config", "XDG_CACHE_HOME": f"{o.home}/.cache", "XDG_DATA_HOME": f"{o.home}/.data", "XDG_STATE_HOME": f"{o.home}/.state"}
os.makedirs(o.home, exist_ok=True)
READY = b"Full access"  # the status rule of an open thread
new = lambda *args: Client([o.program, *args], 120, 40, env)
def close(c):
    c.write(b"\x11"); c.pump(None, .8); c.close()
def timed(c, text, seconds=20, since=0):
    t = c.pump(text, seconds, since)
    if t is None: sys.exit(f"{text!r} did not appear; last output {bytes(c.buf[-400:])!r}")
    return (t - c.t0) * 1e3
if o.pair:
    c = new("--pair", o.pair); timed(c, b"Golden score"); c.pump(None, 2); c.write(b"1"); c.pump(None, 1); close(c)
c = new(o.thread); timed(c, READY); c.pump(None, 3); close(c)
r = {}; v = []
for _ in range(o.runs):
    c = new(); v.append(timed(c, b"Golden score")); c.pump(None, .5); close(c)
r["list_paint_ms"] = [round(st.median(v)), round(pct(v, .95))]
v = []
for _ in range(o.runs):
    c = new(o.thread); p = timed(c, READY); k = c.key("Ж", 10); v.append((p, p + k if k else 9e9)); c.pump(None, .3); c.write(b"\x7f"); c.pump(None, .4); close(c)
r["thread_paint_ms"] = round(st.median(x[0] for x in v)); r["thread_usable_ms"] = round(st.median(x[1] for x in v))
c = new(o.thread); timed(c, READY); c.pump(None, 6); u, n = c.cpu(), len(c.buf); c.pump(None, 8)
r["idle_cpu_pct"] = round((c.cpu() - u) / 8 * 100, 2); r["idle_bytes"] = len(c.buf) - n; r["mem_mb"] = round(c.mem())
def keys():
    rnd, lat, lost = random.Random(1), [], 0
    for i in range(o.keys):
        k = c.key(LETTERS[i % 20]); lost += k is None; lat += [k] if k else []
        c.pump(None, rnd.uniform(.02, .06)); c.write(b"\x7f"); c.pump(None, rnd.uniform(.03, .08))
    return [pct(lat, .5), pct(lat, .95), pct(lat, .99), round(max(lat), 1)], lost
r["key_idle_ms"], _ = keys()
if o.turn:
    subprocess.run(o.turn, shell=True, check=True, stdout=subprocess.DEVNULL); c.pump(None, 5); u, n = c.cpu(), len(c.buf)
    r["key_stream_ms"], r["keys_lost"] = keys(); u, n = c.cpu(), len(c.buf); c.pump(None, 6)
    r["stream_cpu_pct"] = round((c.cpu() - u) / 6 * 100, 1); r["stream_kb_s"] = round((len(c.buf) - n) / 6144, 1); r["mem_stream_mb"] = round(c.mem())
close(c); print(json.dumps(r))
