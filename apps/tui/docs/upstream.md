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

## What T3 cannot do yet

- **Stop one background task**, such as a dev server or a watcher an agent left running. T3 has no command for it:
  `thread.background-work.settle` belongs to the server itself, and T3's own apps stop the whole run. So do we. A single agent
  can be stopped, in the list of agents.
- **Find "Größe" in a message by "groesse".** The machine searches what was said, and T3 folds "ö" to "o" and nothing else. In
  titles both ways of writing are found, because the client looks through those itself.
- **Notice that a workflow file changed while it was edited.** `workflows.saveDefinition` takes a name and a text, but not
  what the text was made from, as `writeFile` does with its revision. We read the file again right before saving and ask when
  it is another one. A change in the moment between the two is overwritten without a word.
- **Look at a workflow file before its code runs.** T3 watches the folder of the workflows and loads every file in it as soon as
  it is there or changes, whoever wrote it. We load none by reading, and the page says so, but only T3 could wait for a yes.
- **Keep more of a terminal than 5,000 lines.** That is a fixed limit of the server (`terminal/Manager.ts`), without a
  setting. It also keeps no width with the lines, so a prompt that was redrawn at another width can lose a line when somebody
  attaches again.

- **Archive a thread and leave its terminals.** On archiving and on deleting T3 closes all of them at once, whatever runs there,
  and drops their text (`terminal.cleanup` in `orchestration-v2/EffectWorker.ts`, with `deleteHistory`). Tried on 2026-12-30 with
  `sleep` in a terminal, a few seconds, a minute and a good minute and a half after its start: the process was gone within two seconds, whether its page
  was open or not, and `^Z` brings back the thread with an empty terminal. So we ask before whenever a terminal is
  open, by its name, and `^Z` says that the thread is back without its terminals. Settling is different (`closeOnSettle` in
  `terminal/Manager.ts`): T3 looks at the processes in that moment, closes only terminals at their prompt and those of scripts
  with “Ends when settled”, and keeps their text. A running command goes on, so settling does not ask.

## Found by us, not reported

Faults of T3 itself, written so that they can be handed in as they stand. Nothing of this was sent: whether and when is
Mathis's decision. Before that, try it again on the newest T3 and look for an issue that says it already.

### Removing an ACP registry agent leaves its npm install on disk

Seen on 2026-12-30 with T3 Code 0.1.18 from source (upstream `936c6b02dba`), Linux x64. A search of the issues that day found
none about it.

> **What happens:** When a provider that came from the ACP registry is removed, what T3 Code installed for it with npm stays on
> disk. For Gemini CLI 0.74.1 that is 123 MB in `~/.t3/tools/gemini/0.74.1/npm`. Nothing says so.
>
> **To reproduce:**
>
> 1. Add Gemini CLI from the ACP registry and wait until it is installed. No sign-in is needed.
> 2. Remove the provider. No other provider uses this agent.
> 3. Look at `~/.t3/tools/gemini`: the install is still there, also after a while.
>
> **Expected:** The install is deleted with the last provider that uses it, as it is for an agent that comes as a binary.
>
> **Cause:** `uninstallManagedBinary` in `packages/provider-acp-registry/src/server/AcpRegistrySupport.ts` only deletes folders
> named after a platform, such as `linux-x86_64`. npm installs lie in a folder `npm` beside them, so it skips them and answers
> `removed: false`. `pruneNpmInstalls` does not take them later either: it keeps every version that has an install receipt, and
> removing the provider leaves the receipt. From the code, `uvx` agents in the folder `python` are skipped the same way; that was
> not tried.
>
> **Possible fix:** Delete `npm` and `python` there too, together with their receipts, and with the same checks as
> `pruneNpmInstalls`: not while a session or a sign-in terminal uses the install, and not when another server shares the tools
> folder.

What we do meanwhile: after removing such an agent the client says that the download can still lie there, and where.

### Search does not find what somebody wrote with `t3 thread start` or `t3 thread send`

Seen on 2026-12-31 with T3 Code 0.1.18 from source (upstream `936c6b02dba`), Linux x64. No search of the issues was made yet.

> **What happens:** A thread that was started with `t3 thread start PROJECT "Plan the migration to mirrored vdevs."` is not found
> by `vdevs`. The same sentence sent from an app is found. Titles and the answers of the agent are found in both.
>
> **Cause:** The command line goes through the MCP tools, which store the message with `createdBy: "agent"`.
> `indexedMessageCondition` in `apps/server/src/orchestration-v2/messageSearchIndex.ts` only takes messages of the role `user`
> that were created by `user`, so that generated notices do not flood the results.
>
> **Expected:** What a person typed in a terminal or a script sent as the first message is found, or the search says that it
> leaves it out.
>
> **Possible fix:** Store what comes from the command line as created by the user, or let the first message of a thread into the
> index whoever created it, and only leave out notices of the server.

What we do meanwhile: when nothing matches, the client says that such messages are not searched. Every app asks the same server
in the same way, so none of them finds it. Reading all those threads for it would load whole conversations for each search.

## Licences of what the program contains

`scripts/build` collects them, `noname --licenses` prints them, and every release has them as `LICENSES.txt`.

- A package without a licence text gets one from `scripts/licenses/`, so far `remark-math`: the standard MIT text with the
  authors from its `package.json`. The build names every package that still has none.
- Bun's own `LICENSE.md` goes in completely, with its notes on the parts it links. It changes with every version, so the build
  stops until `scripts/licenses/bun-VERSION.md` is there.
- JavaScriptCore inside Bun is under LGPL 2, which gives everybody the right to exchange it. Our source is public, the version names
  the commit, and Bun's file says how to build Bun with another JavaScriptCore.
