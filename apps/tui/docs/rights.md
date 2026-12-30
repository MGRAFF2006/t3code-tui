# What a client may do on a machine

Every client has a set of rights on each machine, given when it was paired: `Host.rights`. The server checks each call again, so
greying something out is a kindness and never the protection. While `rights` is null nothing is known yet: grey out nothing.

Source: `RPC_REQUIRED_SCOPES` and `requiredScopesForRpcCall` in
[RpcAuthorization.ts](../../server/src/auth/RpcAuthorization.ts), and
[clientRpcPermissions.ts](../../../packages/contracts/src/clientRpcPermissions.ts). Read for T3 0.1.18.

## Threads

`dispatchCommand` needs one and the same right for every type of command. There is no finer division.

| What | Right |
| --- | --- |
| see threads, search, diffs of turns, titles, archive | `orchestration:read` |
| every command to a thread: send, queue, steer, stop, answer, approve, rename, pin, snooze, settle, archive, delete, group, tags, model, permissions, fork, close a guest link | `orchestration:operate` |
| start a thread, force a stop, stop a workflow of an agent | `orchestration:operate` |
| a message that is nothing but `/logout` | also `providers:manage` |
| upload files for a message, remove them again | `orchestration:operate` |
| see an attachment | `orchestration:read` |
| answer a request for a secret with typed values | `orchestration:operate` |
| answer it with a stored secret | also `providers:manage` |
| send or refuse feedback an agent prepared | `orchestration:operate` |
| move a thread to another machine | `orchestration:operate` |
| create a guest link | `access:write` and `orchestration:read` |
| see guest links | `orchestration:read` |

## Projects, files and Git

| What | Right |
| --- | --- |
| add, change or remove a project, Scratch, a project from a thread | `orchestration:operate` |
| change the scripts of a project or of the machine | `settings:write` and `orchestration:operate` |
| see folders and files, search in them, diffs of the working tree, commits of a branch | `filesystem:read` |
| save a file | `filesystem:write` |
| open in an editor on that machine | `orchestration:operate` |
| Git status and branches | `orchestration:read` |
| commit, push, pull, switch or make a branch, worktrees, clone, publish, make a repository | `source-control:write` |
| commit or push with a pull request from a thread | also `orchestration:read` |
| check a pull request out into a worktree for a thread | also `orchestration:operate` |

## Pull requests and issues

| What | Right |
| --- | --- |
| see them, their diffs, checks and a review guide | `orchestration:read` |
| merge, close, edit, comment, review, labels, reviewers, reactions, mark as viewed, create an issue | `source-control:write` |
| have a review guide written | `orchestration:operate` |
| connect a tracker, sign in to GitHub | `settings:write` |

## Shells, browser and devices

| What | Right |
| --- | --- |
| see which shells there are | `terminal:read` |
| open or look at one, write, resize, clear, end | `terminal:operate` |
| approve commands of a workspace, save a workflow definition | `terminal:operate` |
| see browser tabs and found dev servers | `orchestration:read` |
| open or close a tab | `preview:operate` |
| stop a dev server | `terminal:operate` |
| see devices | `orchestration:read` |
| open, close or switch off one | `orchestration:operate` |
| turn devices on, change where they come from | `settings:write` |
| dictate, read aloud | `orchestration:operate` |
| models, shared words and keys for speech | `settings:write` |

## Machine

| What | Right |
| --- | --- |
| see settings, providers, storage, the load of the machine | `orchestration:read` |
| change settings, clean up storage | `settings:write` |
| settings of providers, MCP servers, sources of secrets, usage limits | `providers:manage` |
| a setting that names a stored secret | also `providers:manage` |
| the browser tunnel, approval of devices for T3 Connect | `access:write` |
| sign in an agent, update or install it, use a reset of a limit | `providers:manage` |
| diagnostics, processes, usage and prices | `diagnostics:read` |
| end a process, update T3, reclaim space of the database | `environment:maintain` |
| scheduled tasks: see them | `orchestration:read` |
| scheduled tasks: change, run, read deliveries | `orchestration:operate` |
| workflow runs: see them | `orchestration:read` |
| workflow runs: answer, resume, cancel | `orchestration:operate` |
| see clients, pairing links and linked machines | `access:read` |
| pair, revoke, link machines, answer requests for that | `access:write` |

What a link or code gives is chosen when it is made, so two clients of the same person can differ.
