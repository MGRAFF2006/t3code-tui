# An agent for test servers

It costs nothing and shows on a real T3 server what the dev replay agent of `apps/server` cannot: a finished plan, several
approvals at once, agents that can be stopped, commands after `/`, requests for a secret, a form of questions, a turn that
fails, suggested prompts. Each model of the provider "Replay for the terminal" is one scenario from [scenarios.ts](scenarios.ts); a new
one is a list of steps there. `/compact` works in all of them.

    scripts/replay/add ~/srv/NAME                                  # before the server starts, or restart it afterwards
    scripts/replay/seed ~/srv/NAME ~/proj/homelab ~/w/next/apps/server   # one thread for each, while it runs

- "Replay that cannot be steered" plays the same scenarios, but T3 takes it for Copilot and neither steers nor restarts its turns.
- "Replay with goals" is [codex.ts](codex.ts), which stands in for Codex: goals (`/goal`), a message in the middle of a turn, and
  levels of effort, which it says back. "blocked", "limit" or "budget" in a goal end it that way, "take 20" in a message makes the turn so many steps long.
- `add` keeps what is in the settings of the server. It sets new threads to Supervised, or nothing would ask.
- A plan waits for an answer only when the thread is in the mode Plan. In the terminal client that is `^O`, then Mode.
- "Agents that can be stopped" starts two real subagents of T3. One works for ten minutes, the other one asks.
- The secret goes to T3 as with a real agent. Type anything, but never a real one.
- There is no scenario for feedback to the T3 team, because sending it there would really send it.
