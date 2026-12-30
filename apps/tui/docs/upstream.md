# Taking a new upstream

`origin` is pingdotgg/t3code. We only ever fetch from it. The test box has to be up, and everything of ours committed.

```sh
git fetch origin main
apps/tui/scripts/upstream-news          # what is new and may concern the client
apps/tui/scripts/upstream-prove         # merge, checks, tests, program and both servers, on the test box; 6 to 10 minutes
```

`upstream-prove` works on a copy and changes nothing here. It ends with "All good" and the commit to merge, or names what
failed. Then, while nobody commits:

```sh
git merge --no-edit HASH                # the commit it named; origin/main may have moved since
vp i                                    # and commit pnpm-lock.yaml if this changed it
```

Uncommitted work in `apps/tui` may stay, upstream never touches it. Once the news are looked through, the hash goes into the line
"Upstream:" of PROGRESS.md.

To take it back before anything was built on it: `git revert -m 1 MERGE`.

**With conflicts** `upstream-prove` lists the files. Resolve them beside this checkout, prove that, then merge the result:

```sh
git worktree add -b tui/upstream ../tui-upstream && cd ../tui-upstream && git merge origin/main
# resolve by the table below, commit
apps/tui/scripts/upstream-prove         # proves this worktree
cd - && git merge tui/upstream && git worktree remove ../tui-upstream && git branch -d tui/upstream
```

**When something broke:** types and tests first, they name the place. A failed probe against the new server alone means the
server behaves differently; against the release alone, that we use something it does not have yet, so ask for it and leave
it out where it is missing. The release is the one Mathis runs: `upstream-prove 0.1.18` once that changes. `access` is not
probed there, because it needs the command line of the source. What a pull request, an issue or a real agent does is not
part of it either.

**When `ssh-spawn.test.ts` fails:** upstream changed how it talks to other machines over SSH. `client/areas/machines/ssh-spawn.ts`
lets through only the commands it knows, so that nothing is installed, started or stopped there without a yes. A form it does not
know does not run at all: SSH stops working, and nothing happens on the other machine. Read what the new command does in
`packages/ssh/src/{tunnel,command}.ts` before `taskOf` learns it. Do the same when the news name a change of `REMOTE_LAUNCH_SCRIPT`,
because ours, in `client/areas/known/remote.ts`, only look and ask in its place.

## Files of upstream this fork changes

| File | Why |
| --- | --- |
| `pnpm-lock.yaml` | the entry for `apps/tui`. On conflict take upstream's file and run `vp i --no-frozen-lockfile`. |

Everything else lives in `apps/tui`.

## Licences of what the program contains

`scripts/build` collects them, `t3-tui --licenses` prints them, and every release has them as `LICENSES.txt`.

- A package without a licence text gets one from `scripts/licenses/`, so far `remark-math`: the standard MIT text with the
  authors from its `package.json`. The build names every package that still has none.
- Bun's own `LICENSE.md` goes in completely, with its notes on the parts it links. It changes with every version, so the build
  stops until `scripts/licenses/bun-VERSION.md` is there.
- JavaScriptCore inside Bun is under LGPL 2, which gives everybody the right to exchange it. Our source is public, the version names
  the commit, and Bun's file says how to build Bun with another JavaScriptCore.
