/** Files that a text names: links, code and full paths, by T3's own rules for what is a file. */
import {
  absoluteFilePathMatches,
  extractInlineCodeSpans,
  extractMarkdownLinkHrefs,
  INLINE_CODE_FILE_LINK_REGEX,
  inlineCodeFilePathCandidate,
  isInlineCodeFileLink,
  parseMarkdownFileLink,
} from "@t3tools/shared/markdownLinks";

export interface FileReference {
  readonly path: string;
  readonly line: number | null;
}

/** In the order of the text, each place once. */
export function filesNamed(text: string): ReadonlyArray<FileReference> {
  const found = new Map<string, FileReference & { readonly at: number }>();
  const add = (href: string, said: string) => {
    const parsed = parseMarkdownFileLink(href);
    if (parsed === null || parsed.path.endsWith("/")) return;
    const line = parsed.line ?? null;
    const key = `${parsed.path}:${line ?? ""}`;
    if (!found.has(key)) found.set(key, { path: parsed.path, line, at: text.indexOf(said) });
  };
  for (const href of extractMarkdownLinkHrefs(text)) add(href, href);
  for (const code of extractInlineCodeSpans(text))
    if (isInlineCodeFileLink(code, INLINE_CODE_FILE_LINK_REGEX))
      add(inlineCodeFilePathCandidate(code) ?? code, code);
  for (const { href, path } of absoluteFilePathMatches(text)) add(href, path);
  return [...found.values()]
    .toSorted((one, other) => one.at - other.at)
    .map(({ path, line }) => ({ path, line }));
}
