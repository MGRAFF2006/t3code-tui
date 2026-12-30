/** The page of a forge where a new pull request waits with its title and text filled in. Pure. */

/** Forges and browsers refuse longer addresses. */
const LONGEST = 7_500;

export function filledPage(
  repository: { readonly web: string; readonly forge: string } | null,
  branch: string,
  { title, text }: { readonly title: string; readonly text: string },
): { readonly url: string; readonly withoutText: boolean } | null {
  const web = repository?.web.replace(/\/$/u, "");
  if (web === undefined) return null;
  const write = (body: string): string | null => {
    switch (repository?.forge) {
      case "github":
        return `${web}/compare/${branch.split("/").map(encodeURIComponent).join("/")}?${new URLSearchParams(
          { quick_pull: "1", title, ...(body === "" ? {} : { body }) },
        )}`;
      case "gitlab":
        return `${web}/-/merge_requests/new?${new URLSearchParams({
          "merge_request[source_branch]": branch,
          "merge_request[title]": title,
          ...(body === "" ? {} : { "merge_request[description]": body }),
        })}`;
      default:
        return null;
    }
  };
  const whole = write(text);
  if (whole === null) return null;
  const withoutText = whole.length > LONGEST;
  return { url: withoutText ? write("")! : whole, withoutText };
}
