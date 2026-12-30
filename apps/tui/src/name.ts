/**
 * What this program is called. Everything that shows the name takes it from here, also the build, the release and the small
 * program in front. Only scripts/installer.sh and README.md have it written out, because people get them as they are:
 * `scripts/rename NEW` changes it there too, and name.test.ts finds what was forgotten.
 *
 * "T3 Code" stands only for T3's own server and apps. Its TRADEMARK.md asks for a name of our own and for the sentence below.
 */
export const COMMAND = "noname";
/** In titles and at the beginning of a sentence. */
export const NAME = COMMAND.slice(0, 1).toUpperCase() + COMMAND.slice(1);
export const UNOFFICIAL =
  "Unofficial. Not affiliated with, endorsed by or maintained by T3 Tools, Inc.";

/** GitHub leads on from an old name, and the number stays the same for ever. */
export const REPOSITORY = "MGRAFF2006/t3code-tui";
export const REPOSITORY_NUMBER = 1420824850;

/** What it was called until 0.2.3. That name still leads here, and who had it keeps the folders of that name. */
export const OLD_COMMAND = "t3-tui";

/** A setting from the environment, such as NONAME_ASCII. The names from before still count. */
export const variable = (name: string, from: NodeJS.ProcessEnv = process.env) =>
  from[`${COMMAND.toUpperCase()}_${name}`] ?? from[`T3_TUI_${name}`];
