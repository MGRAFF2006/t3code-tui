#!/usr/bin/env python3
"""Load and start cost of client-runtime + contracts, per runtime and packaging. Paths are those of the test box.
Usage: rtbench.py [runs]"""
import json, os, statistics as st, subprocess, sys, time
N=int(sys.argv[1]) if len(sys.argv)>1 else 12
H=os.path.expanduser("~"); D=H+"/t/trial/rt"; BUN=H+"/.bun/bin/bun"
N22=H+"/.nvm/versions/node/v22.23.2/bin/node"; N24="/usr/local/bin/node"
env=dict(os.environ, RT_MAIN="1", T3_TOKEN_FILE=H+"/t/trial/token"); env.pop("DBG",None)
cases={
 "node24 source files":[N24,D+"/runtime.ts"], "node24 bundle":[N24,D+"/dist/rt.mjs"], "node24 bundle+cache":[N24,D+"/dist/cc.mjs"],
 "node22 bundle+cache":[N22,D+"/dist/cc.mjs"], "bun source files":[BUN,D+"/runtime.ts"], "bun bundle":[BUN,D+"/dist/rt-bun.js"],
 "bun compiled":[D+"/dist/rt-bin"], "bun compiled+bytecode":[D+"/dist/rt-bc"],
 "node24 empty":[N24,D+"/dist/empty.mjs"], "bun empty":[BUN,D+"/dist/empty.mjs"]}
def cold():
    subprocess.run("sync; echo 3 | sudo -n tee /proc/sys/vm/drop_caches >/dev/null",shell=True); 
def run(c):
    t=time.perf_counter(); p=subprocess.run(c,env=env,capture_output=True,text=True); w=(time.perf_counter()-t)*1e3
    try: return w,json.loads(p.stdout.strip().splitlines()[-1])
    except Exception: return w,{"err":(p.stderr or p.stdout)[-200:]}
print(f"{'case':24}{'import':>8}{'shell':>8}{'thread':>8}{'cpu':>7}{'rssMB':>7}   cold:import/shell")
for k,c in cases.items():
    run(c); cold(); _,cd=run(c); rs=[run(c) for _ in range(N)]
    if "empty" in k: print(f"{k:24}{st.median(r[0] for r in rs):8.0f}  (whole process) rss {st.median(r[1].get('rssMB',0) for r in rs)}"); continue
    g=lambda f:[r[1][f] for r in rs if f in r[1]]
    if not g("thread"): print(k,rs[0][1]); continue
    print(f"{k:24}"+"".join(f"{st.median(g(f)):{w}.0f}" for f,w in (("imported",8),("shell",8),("thread",8),("cpuMs",7),("rssMB",7)))+f"   {cd.get('imported')}/{cd.get('shell')}",flush=True)
