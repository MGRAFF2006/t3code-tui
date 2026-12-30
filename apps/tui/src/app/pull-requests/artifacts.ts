/** What agents and workflows put beside a pull request: reports to read here, pages for the browser. */
import type { Artifact, PullRequest } from "../../client/areas/pulls/types.ts";
import { browse } from "../browse.ts";
import { matching } from "../matching.ts";
import type { App } from "../types.ts";
import { markdownLines } from "./parts.ts";

export async function openArtifacts(app: App, pull: PullRequest): Promise<void> {
  let all: ReadonlyArray<Artifact> = [];
  let pages = 0;
  let hasMore = false;
  const read = async (): Promise<boolean> => {
    const isHere = app.here();
    const found = await app.busy("Reading the artifacts", pull.artifacts(pages + 1));
    if (!found.ok) {
      app.fail(found.message);
      return false;
    }
    pages += 1;
    all = [...all, ...found.artifacts];
    hasMore = found.more;
    return isHere("You went on before the artifacts came.");
  };
  const show = ({ name, text, url }: Artifact) => {
    if (text === null) {
      browse(app, url);
      return;
    }
    app.open({
      kind: "text",
      title: name,
      status: "",
      lines: (width) => markdownLines(text, width),
      keys: [
        { key: "c", label: "copy", run: () => app.copy(text, "Text") },
        { key: "b", label: "browser", run: () => browse(app, url) },
      ],
      foot: () => "",
    });
  };
  const pick = () =>
    app.open({
      kind: "pick",
      title: `Artifacts of #${pull.get().ref.number}`,
      placeholder: "Type to filter",
      enter: "open",
      rows: (query) => [
        ...matching(all, query.trim(), ({ name, author }) => [name, author ?? ""]).map(
          (each, index) => ({
            key: `${index}`,
            title: each.name,
            right: [
              each.author,
              each.sha?.slice(0, 7),
              each.text === null ? "in the browser" : null,
            ]
              .filter(Boolean)
              .join("  "),
            run: () => show(each),
          }),
        ),
        ...(hasMore
          ? [{ key: "more", title: "More", run: () => void read().then((ok) => ok && pick()) }]
          : []),
      ],
    });
  if (!(await read())) return;
  if (all.length === 0) app.say("There are no artifacts for its newest commit.");
  else pick();
}
