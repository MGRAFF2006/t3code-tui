/** "New issue": where it goes, a template, title, text and labels. What was filled in stays until it is created. */
import type { IssuePlace, IssueTemplate } from "../../client/areas/issues/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { matching } from "../matching.ts";
import type { App } from "../types.ts";
import { openIssue } from "./issue-page.ts";

interface Written {
  place: IssuePlace | null;
  template: string;
  title: string;
  text: string;
  labels: ReadonlyArray<string>;
}
const KEPT = "issue:new";
const EMPTY: Written = { place: null, template: "", title: "", text: "", labels: [] };

function read(app: App): Written {
  try {
    const value = JSON.parse(app.kept.read(KEPT) ?? "null") as Partial<Written> | null;
    return { ...EMPTY, ...value };
  } catch {
    return { ...EMPTY };
  }
}

const placeKey = ({ environmentId, projectId, tracker, scope }: IssuePlace) =>
  `${environmentId}:${projectId}:${tracker}:${scope}`;

export async function openCreateIssue(app: App): Promise<void> {
  const isHere = app.here();
  const found = await app.busy("Looking where issues can go", app.client.issuePlaces());
  if (!found.ok) {
    app.fail(found.message, () => void openCreateIssue(app));
    return;
  }
  if (!isHere("You went on before it was known where issues can go.")) return;
  const { places } = found;
  if (places.length === 0) {
    app.fail("No project here has a place for issues. A repository on GitHub or GitLab has one.");
    return;
  }
  const written = read(app);
  const project = app.target()?.projectId;
  // The machine or the project may be gone since then.
  written.place =
    places.find((place) => written.place && placeKey(place) === placeKey(written.place)) ??
    places.find((place) => place.projectId === project) ??
    places[0]!;
  let templates: ReadonlyArray<IssueTemplate> = [];
  const keep = () => {
    const isEmpty = written.title === "" && written.text === "";
    app.kept.write(KEPT, isEmpty ? null : JSON.stringify(written));
    app.redraw();
  };
  const loadTemplates = async () => {
    const { place } = written;
    templates = [];
    if (!place) return;
    const got = await app.client.issueTemplates(place);
    if (got.ok && written.place === place) templates = got.templates;
    app.redraw("data");
  };
  void loadTemplates();

  const pickPlace = () =>
    app.open({
      kind: "pick",
      title: "Where does it go?",
      placeholder: "Type a project",
      rows: (query) =>
        matching(places, query.trim(), ({ projectTitle, scope }) => [projectTitle, scope]).map(
          (place) => ({
            key: placeKey(place),
            title: place.projectTitle,
            right: place.scope,
            run: () => {
              written.place = place;
              written.template = "";
              keep();
              void loadTemplates();
            },
          }),
        ),
    });
  const useTemplate = (template: IssueTemplate | null) => {
    written.template = template?.name ?? "";
    if (template) {
      if (template.title !== "") written.title = template.title;
      written.text = template.text;
      written.labels = template.labels;
    } else written.labels = [];
    keep();
  };
  const pickTemplate = () =>
    app.open({
      kind: "pick",
      title: written.text.trim() === "" ? "Template" : "Template, it replaces the text you have",
      placeholder: "Type to filter",
      rows: (query) =>
        matching([null, ...templates], query.trim(), (each) => [each?.name ?? "None"]).map(
          (each) => ({
            key: each?.name ?? "",
            title: each?.name ?? "None",
            note: each?.about,
            run: () => useTemplate(each),
          }),
        ),
    });
  const ask = (field: "title" | "text") =>
    app.open({
      kind: "ask",
      title: field === "title" ? "Title of the issue" : "Text of the issue",
      placeholder:
        field === "title" ? "What it is about, in a line" : "What happens, and what should happen",
      text: written[field],
      multiline: field === "text",
      enter: "keep",
      left: (text) => {
        written[field] = text;
        keep();
      },
      run: (text) => {
        written[field] = field === "title" ? text.trim() : text;
        keep();
        return null;
      },
    });
  const create = async () => {
    const { place, title, text, labels } = written;
    if (!place) return;
    if (title.trim() === "") {
      app.fail("It needs a title first.");
      return;
    }
    app.closeSheets();
    const stays = app.here();
    const made = await app.busy(
      "Creating the issue",
      app.client.createIssue(place, { title: title.trim(), text, labels }),
    );
    if (!made.ok) {
      app.fail(made.message, () => void create());
      return;
    }
    Object.assign(written, EMPTY);
    app.kept.write(KEPT, null);
    if (!stays(`${title.trim()} is created.`)) return;
    openIssue(app, made.ref);
    app.say("Created.");
  };

  app.open({
    kind: "form",
    title: "New issue",
    rows: () => {
      const lines = written.text.trim().split("\n");
      return [
        {
          ...formRow("place", "Project", written.place?.projectTitle ?? "", written.place?.scope),
          run: pickPlace,
        },
        ...(templates.length > 0
          ? [
              {
                ...formRow(
                  "template",
                  "Template",
                  written.template || "none",
                  written.labels.join(", "),
                ),
                run: pickTemplate,
              },
            ]
          : []),
        { ...formRow("title", "Title", written.title || "none yet"), run: () => ask("title") },
        {
          ...formRow("text", "Text", lines[0] || "none", lines.length > 1 ? "and more" : undefined),
          run: () => ask("text"),
        },
        { ...formAction("create", "Create the issue"), run: () => void create() },
      ];
    },
  });
}
