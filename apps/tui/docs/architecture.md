# How the terminal client is built

Four layers, each in its own folder. A layer only knows the one below it.

| Folder | Owns | Must not know |
| --- | --- | --- |
| `src/term` | the terminal: asking what it can do, keys, mouse, paste, colours, clipboard, notifications, images, restoring it | T3 |
| `src/ui` | drawing, layout, focus, text box, list, markdown, diff | T3 |
| `src/client` | T3 data through `@t3tools/client-runtime`: connection, sign-in, cache, drafts, commands. Seam: `client/types.ts` | the terminal |
| `src/app` | screens and actions: joins `client` and `ui`. One action table feeds keys, hints, `?` and the command palette | RPC, escape codes |

Rules:

- T3's rules come from `@t3tools/client-runtime` (status, order, folding, wording). If a rule only exists in `apps/web`
  or `apps/mobile`, say so in review instead of copying it silently.
- Upstream files are not changed. The unavoidable ones (`pnpm-lock.yaml`) are listed in `apps/tui/docs/upstream.md`.
- An action exists once, in the action table, with name, key, when it applies and what it does. No key handling elsewhere.
- What is not built is not shown. What the terminal cannot do is not shown either.
- Files stay below about 500 lines, one screen or concern each.
