/** What the program says about itself. `scripts/build` fills them in. */
declare const TUI_VERSION: string | undefined;
declare const TUI_LICENSES: string | undefined;
declare const TUI_INSTALLER: string | undefined;

export const version = typeof TUI_VERSION === "undefined" ? "from source" : TUI_VERSION;

/** `scripts/installer.sh`, which also does the updates. null when running from source. */
export const installer = typeof TUI_INSTALLER === "undefined" ? null : TUI_INSTALLER;

/** The licences of T3 Code and of everything built into the program. */
export const licenses =
  typeof TUI_LICENSES === "undefined"
    ? "Running from source: see LICENSE and the packages in node_modules."
    : TUI_LICENSES;
