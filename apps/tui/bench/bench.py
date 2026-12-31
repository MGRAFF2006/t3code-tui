#!/usr/bin/env python3
"""Measures a terminal client in a pty that answers like a modern terminal. Python 3 standard library, Linux only.

  bench.py -c "name=command ..." [-c ...] [--cols 120 --rows 40] [--runs 15] [--cold] [--fix DIR] [--only start,stream]

The client must show the text of --ready on its first screen, echo typed letters in a focused text box, scroll its
transcript with the mouse wheel, and, when STREAM=1 is set, add 200 tokens a second to the last message. FIX names the
message fixture. Prints one JSON object per client. --cold needs password-free sudo to drop the page cache.
"""
import argparse, fcntl, json, os, pty, random, re, select, shlex, signal, statistics as st, struct, subprocess, sys, termios, time

LETTERS = "ЖБГДЗИЙЛПФЦЧШЩЪЫЬЭЮЯ"  # never in the fixture or the stream, so an echo is unambiguous
HZ = os.sysconf("SC_CLK_TCK")
REPLIES = [(rb"\x1b\[5n", lambda m: b"\x1b[0n"),
  (rb"\x1b\[\?(\d+)\$p", lambda m: b"\x1b[?%s;%d$y" % (m[1], 2 if m[1] in (b"2026", b"2004", b"1006", b"1004", b"25") else 0)),
  (rb"\x1b\[c", lambda m: b"\x1b[?6c"), (rb"\x1b\[>0?c", lambda m: b"\x1b[>0;2600;1c"), (rb"\x1b\[\?u", lambda m: b"\x1b[?0u"),
  (rb"\x1b\[6n", lambda m: b"\x1b[1;1R"), (rb"\x1b\[14t", lambda m: b"\x1b[4;800;1200t"), (rb"\x1b\[16t", lambda m: b"\x1b[6;20;10t"),
  (rb"\x1b\]1([01]);\?(?:\x07|\x1b\\)", lambda m: b"\x1b]1" + m[1] + (b";rgb:dddd/dddd/dddd" if m[1] == b"0" else b";rgb:1111/1111/1111") + b"\x1b\\"),
  (rb"\x1b\]4;(\d+);\?(?:\x07|\x1b\\)", lambda m: b"\x1b]4;" + m[1] + b";rgb:8080/8080/8080\x1b\\")]
QUERY = re.compile(b"|".join(b"(?:" + re.sub(rb"\((?!\?)", b"(?:", r) + b")" for r, _ in REPLIES))

LAG = 0.0   # seconds before a query is answered; < 0 never answers
LINK = 0.0  # bytes per second the reader takes, 0 is unlimited

class Client:
    def __init__(s, cmd, cols, rows, env):
        s.due, s.next = [], 0.0
        s.log, s.buf, s.tail = [], bytearray(), b""
        s.fd, slave = pty.openpty(); fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, cols * 10, rows * 20))
        e = {k: v for k, v in os.environ.items() if k not in ("CI", "TMUX", "STREAM", "SSH_CONNECTION", "SSH_TTY", "SSH_CLIENT")}
        # A shell can name the person's own T3 server, and a client signs in to it. A measurement has only what it names itself.
        for k in [k for k in e if k == "HOME" or k.startswith(("T3CODE_", "XDG_"))]: del e[k]
        home = env.get("HOME", "/tmp/bench-has-no-home"); e.update(HOME=home, T3CODE_HOME=home + "/.t3")
        e.update(TERM="xterm-256color", COLORTERM="truecolor"); e.update(env); s.t0 = time.perf_counter()
        s.p = subprocess.Popen(cmd, stdin=slave, stdout=slave, stderr=subprocess.DEVNULL, env=e, start_new_session=True, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
        os.close(slave); os.set_blocking(s.fd, False)
    def pump(s, until=None, seconds=5.0, since=0):
        """Reads until `until` appears after offset `since`. Returns the time of the read that completed it."""
        end = time.perf_counter() + seconds
        while (left := end - time.perf_counter()) > 0:
            t = time.perf_counter()
            while s.due and s.due[0][0] <= t: s.write(s.due.pop(0)[1])
            if s.due: left = min(left, s.due[0][0] - t)
            if LINK and t < s.next: time.sleep(min(left, s.next - t)); continue
            if not select.select([s.fd], [], [], left)[0]:
                if s.due: continue
                break
            try: d = os.read(s.fd, 2048 if LINK else 1 << 20); s.next = time.perf_counter() + (len(d) / LINK if LINK else 0)
            except BlockingIOError: continue
            except OSError: break
            now = time.perf_counter(); at = len(s.buf); s.buf += d; s.log.append((now, d))
            t = s.tail + d
            cut = 0
            for m in QUERY.finditer(t):
                for rx, reply in REPLIES:
                    if (k := re.fullmatch(rx, m[0])):
                        if LAG > 0: s.due.append((now + LAG, reply(k)))
                        elif LAG == 0: s.write(reply(k))
                        break
                cut = m.end()
            s.tail = t[max(cut, len(t) - 32):]
            if until and s.buf.find(until, max(since, at - len(until))) >= 0: return now
        return None
    def write(s, b):
        v = memoryview(b)
        while v:
            try: v = v[os.write(s.fd, v):]
            except BlockingIOError:
                r, w, _ = select.select([s.fd], [s.fd], [], 5)
                if r:
                    d = os.read(s.fd, 1 << 20); s.buf += d; s.log.append((time.perf_counter(), d))
                elif not w: raise TimeoutError("client stopped reading")
    def pids(s):
        out, todo = [], [s.p.pid]
        while todo:
            p = todo.pop(); out.append(p)
            try:
                for t in os.listdir(f"/proc/{p}/task"): todo += map(int, open(f"/proc/{p}/task/{t}/children").read().split())
            except OSError: pass
        return out
    def cpu(s):
        n = 0
        for p in s.pids():
            try: f = open(f"/proc/{p}/stat").read().rsplit(")", 1)[1].split(); n += int(f[11]) + int(f[12])
            except OSError: pass
        return n / HZ
    def mem(s):
        n = 0
        for p in s.pids():
            try: n += int(re.search(r"^VmRSS:\s+(\d+)", open(f"/proc/{p}/status").read(), re.M)[1])
            except (OSError, TypeError): pass
        return n / 1024
    def key(s, c, seconds=3.0):
        at = len(s.buf); t = time.perf_counter(); s.write(c.encode()); r = s.pump(c.encode(), seconds, at)
        return (r - t) * 1e3 if r else None
    def close(s):
        try: os.killpg(s.p.pid, signal.SIGTERM)
        except OSError: pass
        s.pump(None, 0.15)
        try: os.killpg(s.p.pid, signal.SIGKILL)
        except OSError: pass
        s.p.wait(); os.close(s.fd)

def pct(v, p): v = sorted(v); return round(v[min(len(v) - 1, int(len(v) * p))], 1)
def main():
    a = argparse.ArgumentParser(); a.add_argument("-c", action="append", required=True); a.add_argument("--cols", type=int, default=120); a.add_argument("--rows", type=int, default=40)
    a.add_argument("--runs", type=int, default=15); a.add_argument("--keys", type=int, default=200); a.add_argument("--cold", action="store_true"); a.add_argument("--fix", default="fix"); a.add_argument("--sizes", default="200,2000")
    a.add_argument("--ready", default="Golden score"); a.add_argument("--only", default="start,stream,scroll,idle,paste"); a.add_argument("--save", help="directory for raw output, read by frames.mjs"); 
    a.add_argument("--lag", type=float, default=0, help="milliseconds until the terminal answers a query, -1 for never"); a.add_argument("--link", type=float, default=0, help="kB per second the terminal reads, 0 for unlimited")
    o = a.parse_args(); global LAG, LINK; LAG = o.lag / 1e3; LINK = o.link * 1024; only = o.only.split(",")
    for spec in o.c:
        name, cmd = spec.split("=", 1); env = {}; argv = shlex.split(cmd)
        while argv and re.match(r"^[A-Z_0-9]+=", argv[0]): k, v = argv.pop(0).split("=", 1); env[k] = v
        res = {"name": name}
        for size in o.sizes.split(","):
            e = dict(env, FIX=f"{os.path.abspath(o.fix)}/{size}.json"); r = res[size] = {}
            new = lambda **x: Client(argv, o.cols, o.rows, dict(e, **x))
            def ready(c):
                t = c.pump(o.ready.encode(), 20)
                if t is None: c.close(); raise SystemExit(f"{name}: no first screen; last output {bytes(c.buf[-300:])!r}")
                return (t - c.t0) * 1e3
            def start(settle=0.3):
                c = new(); p = ready(c); k = c.key("Ж", 10); u = p + k if k else None; c.pump(None, settle); c.close(); return p, u
            if "start" in only:
                if o.cold:
                    v = []
                    for _ in range(3): subprocess.run("sync; echo 3 | sudo -n tee /proc/sys/vm/drop_caches >/dev/null", shell=True, check=True); v.append(start())
                    r["cold_paint_ms"] = round(st.median(x[0] for x in v)); r["cold_usable_ms"] = round(st.median(x[1] or 9e9 for x in v))
                start(); v = [start() for _ in range(o.runs)]; r["paint_ms"] = round(st.median(x[0] for x in v)); r["usable_ms"] = round(st.median(x[1] or 9e9 for x in v)); r["paint_p95_ms"] = round(pct([x[0] for x in v], .95))
            if "idle" in only:
                c = new(); ready(c); c.pump(None, 4); u, n = c.cpu(), len(c.buf); c.pump(None, 5); r["idle_cpu_pct"] = round((c.cpu() - u) * 20, 2); r["idle_bytes"] = len(c.buf) - n; r["mem_mb"] = round(c.mem()); c.close()
            if "stream" in only:
                c = new(STREAM="1"); ready(c); c.pump(None, 3); u, n, w = c.cpu(), len(c.buf), len(c.log); c.pump(None, 8)
                r["stream_cpu_pct"] = round((c.cpu() - u) / 8 * 100, 1); r["stream_kb_s"] = round((len(c.buf) - n) / 8192, 1); d = bytes(c.buf[n:]); r["stream_erases"] = len(re.findall(rb"\x1b\[\d*[JK]", d))
                sync = sum(len(x) for x in re.findall(rb"\x1b\[\?2026h.*?\x1b\[\?2026l", d, re.S)); r["in_sync_pct"] = round(100 * sync / max(1, len(d)))
                if o.save: json.dump({"cols": o.cols, "rows": o.rows, "from": w, "chunks": [x.hex() for _, x in c.log]}, open(f"{o.save}/{name}-{size}.json", "w"))
                rnd = random.Random(1); lat, lost = [], 0
                for i in range(o.keys):
                    k = c.key(LETTERS[i % 20]); lost += k is None; lat += [k] if k else []
                    c.pump(None, rnd.uniform(.02, .06)); c.write(b"\x7f"); c.pump(None, rnd.uniform(.03, .08))
                r["key_ms"] = [pct(lat, .5), pct(lat, .95), pct(lat, .99)] if lat else None; r["keys_lost"] = lost; r["mem_stream_mb"] = round(c.mem()); c.close()
            if "scroll" in only:
                c = new(); ready(c); c.pump(None, 1.5); u, n = c.cpu(), len(c.buf)
                for _ in range(120): c.write(b"\x1b[<64;%d;10M" % (o.cols - 20)); c.pump(None, 1 / 30)
                r["scroll_kb_s"] = round((len(c.buf) - n) / 4096, 1); r["scroll_cpu_pct"] = round((c.cpu() - u) / 4 * 100, 1); c.close()
            if "paste" in only and size == o.sizes.split(",")[0]:
                c = new(); ready(c); c.pump(None, 1.5); at = len(c.buf); body = ("pasted text with some words " * 3 + "\r") * 1190 + "Щ"; t = time.perf_counter(); c.write(b"\x1b[200~" + body.encode() + b"\x1b[201~"); x = c.pump("Щ".encode(), 20, at)
                r["paste_100k_ms"] = round((x - t) * 1e3) if x else None; c.pump(None, .3); v = [c.key(l) for l in LETTERS[:10]]; r["key_after_paste_ms"] = round(st.median([y for y in v if y] or [9e9]), 1); c.close()
        print(json.dumps(res), flush=True)
if __name__ == "__main__": main()
