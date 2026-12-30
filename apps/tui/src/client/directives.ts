/**
 * Codex writes some things as directives: a file it cites, a next step and a template it saved. T3's rules turn them into
 * Markdown. Their parser is large, so it loads with the first message that has one.
 */
import type { SavedTemplate } from "./entry-types.ts";

const MARK = /:codex-(?:file-citation|followup)|::artifact-template\{/u;

type Rules = typeof import("./directive-rules.ts");
let rules: Rules | null = null;
let loading: Promise<void> | null = null;

export interface Told {
  readonly text: string;
  readonly templates: ReadonlyArray<SavedTemplate>;
}

/** null while the rules load: `loaded` is called once they are there. A text without any comes back as it is. */
export function toldBy(text: string, loaded: () => void): Told | null {
  if (!MARK.test(text)) return { text, templates: [] };
  if (rules !== null) return rules.told(text);
  loading ??= import("./directive-rules.ts").then((module) => {
    rules = module;
  });
  // Without them the text stays as it was written.
  void loading.then(loaded, () => {
    loading = null;
  });
  return null;
}
