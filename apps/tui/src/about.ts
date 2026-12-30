/** What the program says about itself. `scripts/build` fills both in. */
declare const TUI_VERSION: string | undefined;
declare const TUI_LICENSES: string | undefined;

export const version = typeof TUI_VERSION === "undefined" ? "from source" : TUI_VERSION;

/** The licences of T3 Code and of everything built into the program. */
export const licenses =
  typeof TUI_LICENSES === "undefined"
    ? "Running from source: see LICENSE and the packages in node_modules."
    : TUI_LICENSES;
