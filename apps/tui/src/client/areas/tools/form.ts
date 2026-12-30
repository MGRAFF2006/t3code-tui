/** Between the form a person fills in and T3's own draft, whose rules say what is wrong and what is sent. */
import {
  draftProblem,
  draftProblemCopy,
  initialDraft,
  type McpServerDraft,
  type McpServerFormMode,
  newVariableDraft,
} from "@t3tools/client-runtime/mcp-server-form";
import { newArgumentRow } from "@t3tools/client-runtime/argument-rows";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { mSource } from "gt-i18n";
import type { ServerForm } from "./types.ts";

export function formOf(mode: McpServerFormMode, settings: ServerSettings): ServerForm {
  const draft = initialDraft(mode, settings);
  const { oauth } = draft;
  return {
    name: draft.name,
    kind: draft.kind === "stdio" ? "command" : "address",
    command: draft.command,
    arguments: draft.args.map(({ value }) => value),
    url: draft.url,
    values: draft.variables.map(({ name, value, sensitive, savedAs }) => ({
      name,
      // T3 sends no secret; one that is typed in an agent's own file comes empty as well.
      value,
      secret: sensitive,
      saved: savedAs ?? null,
    })),
    everySession: draft.eager,
    client: oauth.manual
      ? {
          id: oauth.clientId,
          secret: oauth.clientSecret,
          secretSaved: oauth.secretSaved,
          issuer: oauth.issuer,
          tokenEndpoint: oauth.tokenEndpoint,
        }
      : null,
  };
}

export function draftFrom(
  mode: McpServerFormMode,
  settings: ServerSettings,
  form: ServerForm,
): McpServerDraft {
  const before = initialDraft(mode, settings);
  return {
    ...before,
    name: form.name,
    kind: form.kind === "command" ? "stdio" : "http",
    command: form.command,
    args: form.arguments.map((value) => newArgumentRow(value)),
    url: form.url,
    eager: form.everySession,
    variables: form.values.map(({ name, value, secret, saved }) => ({
      ...newVariableDraft(),
      name,
      value,
      sensitive: secret,
      ...(saved === null ? {} : { savedAs: saved }),
    })),
    oauth: {
      ...before.oauth,
      manual: form.client !== null,
      clientId: form.client?.id ?? "",
      clientSecret: form.client?.secret ?? "",
      secretSaved: form.client?.secretSaved ?? false,
      issuer: form.client?.issuer ?? "",
      tokenEndpoint: form.client?.tokenEndpoint ?? "",
    },
  };
}

export function problemOf(draft: McpServerDraft, taken: ReadonlySet<string>): string | null {
  const problem = draftProblem(draft, taken);
  if (problem === undefined) return null;
  const words = mSource(draftProblemCopy(problem));
  if (problem.field !== "variable") return words;
  const at = draft.variables.findIndex(({ id }) => id === problem.id);
  const name = draft.variables[at]?.name.trim();
  // The sentence of T3 stands below its field; here it has to name it.
  return `${name ? `“${name}”` : `Value ${at + 1}`}: ${words}`;
}
