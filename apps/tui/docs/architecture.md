# How the terminal client is built

Four layers, each in its own folder. A layer only knows the one below it.

| Folder | Owns | Must not know |
| --- | --- | --- |
| `src/term` | the terminal: asking what it can do, keys, mouse, paste, colours, clipboard, notifications, images, restoring it | T3 |
| `src/ui` | drawing, layout, focus, text box, list, markdown, diff | T3 |
| `src/client` | T3 data through `@t3tools/client-runtime`: connection, sign-in, cache, drafts, commands. Seam: `client/types.ts` | the terminal |
| `src/app` | screens and actions: joins `client` and `ui`. One action table feeds keys, hints, `?` and the command palette | RPC, escape codes |

Technology (measured, see [tech-trial.md](tech-trial.md)): an own small cell renderer in TypeScript, shipped as one binary
compiled with Bun. The code uses no API that only Bun has, so it also runs and is tested under Node. T3's client packages run in
a worker thread, because loading them would stop the keyboard; the screen is painted first. If the editor and selection are not
solid at the end of the first milestone, `ui/types.ts` is the seam behind which OpenTUI can take over.

Rules:

- T3's rules come from `@t3tools/client-runtime` (status, order, folding, wording). If a rule only exists in `apps/web`
  or `apps/mobile`, say so in review instead of copying it silently.
- Upstream files are not changed. The unavoidable ones (`pnpm-lock.yaml`) are listed in `apps/tui/docs/upstream.md`.
- An action exists once, in the action table, with name, key, when it applies and what it does. No key handling elsewhere.
- What is not built is not shown. What the terminal cannot do is not shown either.
- The start only reads what the list, an open thread, a new one and Ctrl+K need. In the worker everything else goes into
  `client/late.ts`, which loads with the first page that asks for it. In the interface nothing imports a value of
  `@t3tools/contracts`: that brings Effect along, and `scripts/build` refuses it. A page that needs one opens with `openLate`.
- What a key began opens nothing in front of somebody who went on: `app.open`, `push`, `openThread`, `toList` and
  `closeSheets` look by themselves (`src/app/shell/works.ts`), and what came late waits behind `^R`. `app.anyway` is for what
  has looked itself. It does not help with what is read anew after waiting: take the marked row and the machine before it.
- Files stay below about 500 lines, one screen or concern each.
- Pages are built from the four blocks in [design-areas.md](design-areas.md), which exist once in `src/ui/blocks`.
- Tests run screens against `client/fake.ts` and a screen in memory, and compare what a person would see.
