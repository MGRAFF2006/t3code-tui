import "./i18n.ts";
import {
  codexArtifactTemplatePresentationLabel,
  codexArtifactTemplatePromptToAppend,
} from "@t3tools/shared/codexArtifactTemplates";
import { markdownWithCodexArtifactTemplateNames } from "@t3tools/shared/codexArtifactTemplatesMarkdown";
import {
  renderCodexInlineDirectivesAsMarkdown,
  splitCodexArtifactTemplateMarkdown,
} from "@t3tools/shared/codexMarkdownDirectives";
import { mSource } from "gt-i18n";
import type { Told } from "./directives.ts";

export const told = (text: string): Told => ({
  text: renderCodexInlineDirectivesAsMarkdown(
    markdownWithCodexArtifactTemplateNames(text, mSource),
    { gfm: true },
  ),
  templates: splitCodexArtifactTemplateMarkdown(text).flatMap((part) =>
    part.kind === "artifact-template"
      ? [
          {
            name: part.template.displayName,
            what: codexArtifactTemplatePresentationLabel(part.template.artifactKind),
            // Never null for an empty draft.
            prompt: codexArtifactTemplatePromptToAppend("", part.template) ?? "",
          },
        ]
      : [],
  ),
});
