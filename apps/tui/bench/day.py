#!/usr/bin/env python3
"""What a program costs that stays open all day. Linux only, needs an installed T3 checkout for the servers.

  day.py seed DIR [--machines 2 --threads 450 --settled 400 --working 13]    once: servers of their own with data
  day.py run DIR NAME=PROGRAM[:VIEW[:open]] ... [--minutes 5] [--disturb]    starts them, the agents and the programs
  day.py stop DIR                                                            if a run was broken off

VIEW is front, away (the terminal says that it has no focus) or detached (tmux without a window on it). With :open a
thread at work is in front, else the list. --disturb restarts a server and takes the network away on the way, for runs of
two hours. Example, two builds side by side, after `day.py seed ~/.cache/day` (seven minutes):

  day.py run ~/.cache/day old=./t3-tui-old:front new=./t3-tui:front old=./t3-tui-old:away:open new=./t3-tui:away:open

Every run begins with what `seed` made. It waits --settle seconds before it measures: without focus reports a program
takes two minutes to see that nobody is there. It prints what each program used (CPU in % of a core, `other` are the
helpers of Bun, `wakes` how often a thread woke up) and keeps a sample a minute in DIR/samples.jsonl. The T3 checkout is
this one unless --repo names another. The servers have their base folders in DIR and ports from 7871 on. Compare only
what ran side by side: on a machine with other work the same program can need twice as much an hour later.
"""
import argparse, json, os, random, re, shutil, signal, sqlite3, string, subprocess, sys, threading, time, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench import Client

HERE = os.path.dirname(os.path.abspath(__file__)); HZ = os.sysconf("SC_CLK_TCK"); PORT = 7871; PROJECTS = 20
a = argparse.ArgumentParser(); a.add_argument("what", choices=["seed", "run", "stop"]); a.add_argument("dir"); a.add_argument("programs", nargs="*")
a.add_argument("--repo", default=os.path.join(HERE, "../../..")); a.add_argument("--machines", type=int, default=2); a.add_argument("--threads", type=int, default=450)
a.add_argument("--settled", type=int, default=400); a.add_argument("--working", type=int, default=13); a.add_argument("--minutes", type=float, default=5); a.add_argument("--settle", type=int, default=130); a.add_argument("--disturb", action="store_true")
o = a.parse_args(); DIR = os.path.abspath(o.dir); SERVER = os.path.join(os.path.abspath(o.repo), "apps/server")
say = lambda *words: print(time.strftime("%H:%M:%S"), *words, flush=True)
base = lambda m: f"{DIR}/m{m}"
ENV = {**{k: v for k, v in os.environ.items() if not k.startswith("T3")}, "T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD": "0", "T3CODE_NO_BROWSER": "1"}

def t3(m, *args, must=True):
    done = subprocess.run(["node", "src/bin.ts", *args, "--base-dir", base(m)], cwd=SERVER, env=ENV, capture_output=True, text=True)
    if must and done.returncode: sys.exit(f"t3 {' '.join(args)}: {done.stderr[-600:]}")
    return done.stdout
def up(m):
    log = open(f"{base(m)}/server.log", "a")
    p = subprocess.Popen(["node", "src/bin.ts", "serve", "--base-dir", base(m), "--port", str(PORT + m), "--host", "127.0.0.1"], cwd=SERVER, env=ENV, stdout=log, stderr=log, start_new_session=True)
    open(f"{base(m)}/server.pid", "w").write(str(p.pid))
    for _ in range(60):
        if "token=" in t3(m, "pair", must=False): break
        time.sleep(2)
    else: sys.exit(f"the server of machine {m} did not start, see {base(m)}/server.log")
def down(m):
    """Ends only what `up` started: the number is checked against the folder it serves."""
    try: pid = int(open(f"{base(m)}/server.pid").read()); mine = base(m).encode() in open(f"/proc/{pid}/cmdline", "rb").read()
    except (OSError, ValueError): return
    if not mine: return
    os.killpg(pid, signal.SIGTERM)
    for _ in range(40):
        try:
            if os.waitpid(pid, os.WNOHANG)[0]: break
        except ChildProcessError:
            if not os.path.exists(f"/proc/{pid}"): break
        time.sleep(.25)
    else: os.killpg(pid, signal.SIGKILL)
    os.remove(f"{base(m)}/server.pid")
def start(m, project, title, model):
    out = t3(m, "thread", "start", f"{base(m)}/p/project-{project:02}", "Go.", "--title", title, "--provider", "tuiReplay", "--model", model, "--json")
    return re.search(r"mcp:[\w-]+", out)[0]
share = lambda total, m: total // o.machines + (m < total % o.machines)

def copies(m, total, settled):
    """Copies the finished threads in the database of a server that does not run, until there are `total`."""
    db = sqlite3.connect(f"{base(m)}/userdata/statev2.sqlite"); random.seed(m)
    names = [n for (n,) in db.execute("select name from sqlite_master where type='table' and name like 'orchestration_v2_%'") if "search" not in n and "outbox" not in n]
    info = {n: list(db.execute(f'pragma table_info("{n}")')) for n in names}; info = {n: i for n, i in info.items() if any(c[1] == "thread_id" for c in i)}
    cols = {n: [c[1] for c in i if not (c[5] and c[2].upper() == "INTEGER")] for n, i in info.items()}
    THREADS = "orchestration_v2_projection_threads"; projects = [r[0] for r in db.execute("select project_id from projection_projects where deleted_at is null")]
    done = list(db.execute(f"select thread_id, project_id from {THREADS} where title like 'Finished %'")); have = db.execute(f"select count(*) from {THREADS}").fetchone()[0]
    rows = {n: {t: db.execute(f'select {",".join(cols[n])} from "{n}" where thread_id=?', (t,)).fetchall() for t, _ in done} for n in cols}
    ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<=:)[\w-]{22}(?![\w-])"); letters = string.ascii_letters + string.digits
    words = "timer display Größe 日本語 backup calendar penalty export mirror login".split()
    for i in range(have, total):
        thread, project = done[i % len(done)]; into = projects[i % len(projects)]; new = {project: into}
        fresh = lambda old: str(uuid.UUID(int=random.getrandbits(128))) if len(old) == 36 else "".join(random.choices(letters, k=22))
        swap = lambda v: ID.sub(lambda x: new.setdefault(x[0], fresh(x[0])), v) if isinstance(v, str) else v
        title = f"Task {i}: {random.choice(words)} and {random.choice(words)}"
        for n in cols:
            for r in rows[n][thread]:
                v = [swap(x) for x in r]
                if n == THREADS:
                    at = cols[n].index; load = json.loads(v[at("payload_json")]); load["title"] = v[at("title")] = title
                    if i - have < settled:
                        load["settledOverride"] = "settled"; load["settledAt"] = load.get("updatedAt") or load["createdAt"]
                        for column, field in (("settled_override", "settledOverride"), ("settled_at", "settledAt")):
                            if column in cols[n]: v[at(column)] = load[field]
                    v[at("payload_json")] = json.dumps(load)
                # Some tables count what is in others, and a trigger has filled them already.
                db.execute(f'insert or ignore into "{n}" ({",".join(cols[n])}) values ({",".join("?" * len(v))})', v)
    db.commit(); have = db.execute(f"select count(*) from {THREADS}").fetchone()[0]
    if have != total: sys.exit(f"{have} threads instead of {total}")
    say(f"machine {m}: {have} threads")

def seed():
    if os.path.exists(DIR): sys.exit(f"{DIR} is there already")
    git = lambda d, *args: subprocess.run(["git", "-C", d, "-c", "user.name=t", "-c", "user.email=t@t", *args], check=True, capture_output=True)
    for m in range(o.machines):
        os.makedirs(f"{base(m)}/userdata"); off = {n: {"enabled": False} for n in ("claudeAgent", "cursor", "opencode", "codex")}
        json.dump({"telemetryTier": "off", "providers": off}, open(f"{base(m)}/userdata/settings.json", "w"))
        subprocess.run([f"{HERE}/../scripts/replay/add", base(m)], check=True, stdout=subprocess.DEVNULL); up(m)
        for i in range(PROJECTS):
            d = f"{base(m)}/p/project-{i:02}"; os.makedirs(d); git(d, "init", "-q", "-b", "main"); open(f"{d}/README.md", "w").write(f"# {i}\n"); git(d, "add", "."); git(d, "commit", "-qm", "init"); t3(m, "project", "add", d)
        for i in range(6): start(m, i, f"Finished {i}", "short")
        time.sleep(25); down(m); copies(m, share(o.threads - o.working, m), share(o.settled, m))
        os.makedirs(f"{DIR}/seeded", exist_ok=True); shutil.copytree(base(m), f"{DIR}/seeded/m{m}", symlinks=True)

def look(pid):
    """What a process has used so far. `wakes`: how often each of its threads went to sleep and came back."""
    cpu, wakes = {}, {}
    for t in os.listdir(f"/proc/{pid}/task"):
        try: s = open(f"/proc/{pid}/task/{t}/stat").read(); w = open(f"/proc/{pid}/task/{t}/status").read()
        except OSError: continue
        name = "main" if int(t) == pid else s[s.index("(") + 1:s.rindex(")")]; f = s[s.rindex(")") + 2:].split()
        cpu[name] = cpu.get(name, 0) + (int(f[11]) + int(f[12])) / HZ; wakes[t] = int(re.search(r"^voluntary_ctxt_switches:\s+(\d+)", w, re.M)[1])
    f = open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split(); io = dict(l.split(": ") for l in open(f"/proc/{pid}/io").read().splitlines()); m = open(f"/proc/{pid}/smaps_rollup").read()
    private = sum(int(x) for x in re.findall(r"^Private_(?:Clean|Dirty):\s+(\d+)", m, re.M)) / 1024
    return dict(at=time.time(), cpu=cpu, total=(int(f[11]) + int(f[12])) / HZ, wakes=wakes, disk=int(io["write_bytes"]), private=private, fds=len(os.listdir(f"/proc/{pid}/fd")))
def row(name, x, y):
    s = y["at"] - x["at"]; use = lambda k: (y["cpu"].get(k, 0) - x["cpu"].get(k, 0)) / s * 100
    wakes = sum(n - x["wakes"][t] for t, n in y["wakes"].items() if t in x["wakes"])  # helpers of Bun that ended meanwhile are left out
    return f"{name:28} CPU {(y['total'] - x['total']) / s * 100:5.2f} %  main {use('main'):5.2f}  worker {use('Worker'):5.2f}  other {(y['total'] - x['total'] - sum(y['cpu'].get(k, 0) - x['cpu'].get(k, 0) for k in ('main', 'Worker'))) / s * 100:5.2f}   wakes {wakes / s:4.0f}/s   disk {(y['disk'] - x['disk']) / s / 1024:6.1f} KB/s   private {y['private']:4.0f} MB   files {y['fds']}"

def relay(m):
    """The network between the programs and a machine. SIGSTOP takes it away."""
    code = "import socket,threading,sys\nA,B=map(int,sys.argv[1:])\ns=socket.create_server(('127.0.0.1',A))\ndef pipe(a,b):\n  try:\n    while d:=a.recv(65536): b.sendall(d)\n  except OSError: pass\n  for x in (a,b):\n    try: x.shutdown(2)\n    except OSError: pass\nwhile 1:\n  a,_=s.accept()\n  try: b=socket.create_connection(('127.0.0.1',B))\n  except OSError: a.close(); continue\n  for x,y in ((a,b),(b,a)): threading.Thread(target=pipe,args=(x,y),daemon=True).start()"
    return subprocess.Popen([sys.executable, "-c", code, str(PORT + 20 + m), str(PORT + m)])

def run():
    servers = [m for m in range(o.machines)]; tmux = ["tmux", "-L", f"day-{os.getpid()}"]; clients, pids, relays, ends = {}, {}, [], threading.Event()
    shutil.rmtree(f"{DIR}/homes", ignore_errors=True)  # they are signed in to the servers of the last run
    for m in servers:
        shutil.rmtree(base(m)); shutil.copytree(f"{DIR}/seeded/m{m}", base(m), symlinks=True); up(m); relays.append(relay(m))
    try:
        env = lambda h: {"HOME": h, "XDG_CONFIG_HOME": h + "/c", "XDG_CACHE_HOME": h + "/k", "XDG_DATA_HOME": h + "/d", "XDG_STATE_HOME": h + "/s", "T3CODE_HOME": h + "/none"}
        specs = []
        for spec in o.programs:
            name, rest = spec.split("=", 1); program, *how = rest.split(":"); program = os.path.abspath(program); thread = "open" in how; view = next((h for h in how if h != "open"), "front")
            h = f"{DIR}/homes/{name}"; specs.append((name, program, view, thread, h))
            if not os.path.isdir(h):
                os.makedirs(h)
                for m in servers:
                    link = re.search(r"http\S*token=\S+", t3(m, "pair"))[0].replace(f":{PORT + m}", f":{PORT + 20 + m}")
                    c = Client([program, "--pair", link], 120, 40, env(h)); c.pump(b"Finished", 60) or sys.exit(f"{name} does not show machine {m}"); c.pump(None, 15); c.write(b"\x11"); c.pump(None, 2); c.close()
        busy = [(m, start(m, 10 + i % 10, f"Busy {m}.{i}", "busy")) for m in servers for i in range(share(o.working, m))]; say(len(busy), "agents work")
        for name, program, view, thread, h in specs:
            key = f"{name} {view}{' open' if thread else ''}"
            args = [program, *([busy[0][1]] if thread else [])]
            if view == "detached":
                pane = f"d{len(pids)}"; sets = " ".join(f"{k}='{v}'" for k, v in env(h).items())
                subprocess.run([*tmux, "new-session", "-d", "-s", pane, "-x", "120", "-y", "40", f"exec env {sets} {' '.join(args)}"], check=True)
                pids[key] = int(subprocess.run([*tmux, "display", "-p", "-t", pane, "#{pane_pid}"], capture_output=True, text=True).stdout)
            else:
                c = clients[key] = Client(args, 120, 40, env(h)); c.pump(None, 8); c.p.poll() is None or sys.exit(f"{key} has ended by itself"); open(f"{DIR}/{key.replace(' ', '-')}.first", "wb").write(bytes(c.buf)); pids[key] = c.p.pid
                c.write(b"\x1b[O" if view == "away" else b"\x1b[I")
        def drain():
            while not ends.is_set():
                for c in clients.values(): c.pump(None, .02); c.buf.clear(); c.log.clear()
                time.sleep(.05)
        def work():
            while not ends.wait(1500):
                for m, thread in busy: t3(m, "thread", "send", thread, "Go on.")
        for each in (drain, work): threading.Thread(target=each, daemon=True).start()
        def restart(): down(0); up(0); [t3(m, "thread", "send", t, "Go on.") for m, t in busy if m == 0]
        plan = [(.25, "a server restarts", restart), (.4, "no network", lambda: [r.send_signal(signal.SIGSTOP) for r in relays]), (.44, "network again", lambda: [r.send_signal(signal.SIGCONT) for r in relays]), (.6, "a server restarts", restart)] if o.disturb else []
        time.sleep(o.settle); began = time.time(); first = {k: look(p) for k, p in pids.items()}; log = open(f"{DIR}/samples.jsonl", "a", buffering=1); last = first; say("measuring")
        while (spent := time.time() - began) < o.minutes * 60:
            time.sleep(min(60, max(1, o.minutes * 60 - spent))); last = {k: look(p) for k, p in pids.items()}
            for k, v in last.items(): log.write(json.dumps({"name": k, **v}) + "\n")
            while plan and time.time() - began > plan[0][0] * o.minutes * 60: _, what, act = plan.pop(0); say(what); act()
        for i, k in enumerate(pids):
            if " detached" in k: open(f"{DIR}/{k.replace(' ', '-')}.last", "w").write(subprocess.run([*tmux, "capture-pane", "-p", "-t", f"d{i}"], capture_output=True, text=True).stdout)
        for k in pids: print(row(k, first[k], last[k]))
    finally:
        ends.set(); time.sleep(.3)
        for c in clients.values(): c.close()
        subprocess.run([*tmux, "kill-server"], capture_output=True)
        for r in relays: r.kill()

try: {"seed": seed, "run": run, "stop": lambda: None}[o.what]()
finally: [down(m) for m in range(o.machines)]
