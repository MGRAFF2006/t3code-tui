# Upstream files this fork changes

| File | Why |
| --- | --- |
| `pnpm-lock.yaml` | the entry for `apps/tui`. On conflict take upstream's file and run `vp i`. |

Everything else lives in `apps/tui`.

# Licences of what the program contains

`scripts/build` collects them, `t3-tui --licenses` prints them, and every release has them as `LICENSES.txt`.

- A package without a licence text gets one from `scripts/licenses/`, so far `remark-math`: the standard MIT text with the
  authors from its `package.json`. The build names every package that still has none.
- Bun's own `LICENSE.md` goes in completely, with its notes on the parts it links. It changes with every version, so the build
  stops until `scripts/licenses/bun-VERSION.md` is there.
- JavaScriptCore inside Bun is under LGPL 2, which gives everybody the right to exchange it. Our source is public, the version names
  the commit, and Bun's file says how to build Bun with another JavaScriptCore.
