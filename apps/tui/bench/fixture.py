#!/usr/bin/env python3
"""fixture.py N OUT.json : N messages of markdown and code, forty threads. No Cyrillic: the bench types those."""
import json, sys
n=int(sys.argv[1]); T=["Golden score timer drifts after a pause","Add keyboard control for penalties","Which date format for the calendar?","Move member list to the server","Größere Anzeige für 日本語 names 🥋","Plan the switch to ZFS mirrors","Refactor the alert rules","Watch the restore run"]
st=["working","input","woken","done"]
threads=[{"title":T[i%8]+("" if i<8 else f" {i}"),"state":st[i%4],"age":f"{i+1}m"} for i in range(40)]
P="The timer reads `performance.now()` once per frame and keeps **only** the start point, so a pause can never add an error that grows with every stop of the bout. Umlauts äöü, 日本語, 👩‍👩‍👧, 🇩🇪 and é stay aligned."
m=[]
for i in range(n):
    if i%4==0: m.append({"role":"user","md":f"Message {i}: please check why the clock drifts and keep the change small."})
    else: m.append({"role":"agent","md":f"## Step {i}\n\n{P}\n\n- first check `src/timer{i}.ts`\n- then the **display** module, which reads the same value and formats it for the table\n\n```ts\nexport function advance{i}(state: State, now: number) {{\n  const elapsed = now - state.startedAt;\n  if (state.paused) return state;\n  return {{ ...state, elapsed }}; // {i}\n}}\n```\n\nDone, all {i} tests pass."})
m.append({"role":"agent","md":"Streaming answer. "})
json.dump({"threads":threads,"messages":m},open(sys.argv[2],"w"),ensure_ascii=False)
