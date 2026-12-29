# Upstream files this fork changes

| File | Why |
| --- | --- |
| `pnpm-lock.yaml` | the entry for `apps/tui`. On conflict take upstream's file and run `vp i`. |

Everything else lives in `apps/tui`.

# Open before anything is published

Licences of what the compiled program contains (`scripts/build` writes them, `--licenses` prints them):

- `remark-math` 6.0.0 says MIT in its `package.json` but ships no licence text. The text is in its repository.
- The program contains Bun 1.5: Bun itself is MIT, JavaScriptCore is under LGPL 2, and other parts have their own licences.
  Our file only has a note and a link to <https://bun.com/docs/project/licensing>. Decide whether the full texts go in,
  and how the LGPL's right to exchange that part is met.
