/** What a new thread starts with, as it stands on its page. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ModelChoice, NewThreadDefaults, Project } from "../../client/types.ts";
import { bold, padded, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import type { Surface } from "../../ui/types.ts";
import { fullName, optionWords, PERMISSION_NOTES, PERMISSIONS } from "../options/groups.ts";
import { noProject } from "./unplaced.ts";
import { folderHint } from "../projects/names.ts";
import { count } from "../format.ts";
import type { App } from "../types.ts";

const NAMES = 14;
const VALUES = 20;
const EARLIER =
  "You worked with an agent here before? ^K “Take over earlier sessions” brings those conversations in.";

export interface Values {
  readonly project: Project | null;
  readonly why: string;
  readonly workspace: readonly [place: string, note: string];
  readonly group: string | null;
  /** The names of the models when one message goes to several. */
  readonly several: ReadonlyArray<string>;
  /** A wanted model that is not there any more. */
  readonly lost: string | null;
  readonly picked: ModelChoice | null;
  readonly model: ModelSelection | null;
  readonly permissions: {
    /** null: only the machine knows. */
    readonly wanted: RuntimeMode | null;
    /** null: the model has nothing that narrow. */
    readonly given: RuntimeMode | null;
    readonly isChosen: boolean;
    readonly from: NewThreadDefaults["runtimeModeFrom"] | null;
  };
  /** What was left unsent in another project. */
  readonly elsewhere: {
    readonly text: string;
    readonly files: number;
    readonly project: Project;
  } | null;
  readonly isPlan: boolean;
  /** T3 looks for the machine once it starts. */
  readonly isPlaced: boolean;
  /** Why the last start came to nothing. */
  readonly refused: string | null;
}

type Words = readonly [value: string, about: string];

function permissionWords(
  { wanted, given, isChosen, from }: Values["permissions"],
  unknown: Words,
): Words {
  if (wanted === null) return unknown;
  if (given === null) return [PERMISSIONS[wanted], "this model does not have it, ^O"];
  if (given !== wanted)
    return [PERMISSIONS[given], `because this model does not have “${PERMISSIONS[wanted]}”`];
  if (isChosen) return [PERMISSIONS[given], PERMISSION_NOTES[given]];
  return [
    PERMISSIONS[given],
    from === "project" ? "from the project" : "from the machine's settings",
  ];
}

function modelWords({ lost, picked, model }: Values, unknown: Words): Words {
  if (lost !== null) return [lost, "is not there any more, ^O chooses another"];
  return picked ? [fullName(picked), optionWords(picked, model, true)] : unknown;
}

function elsewhereWords(
  app: App,
  { text, files, project }: NonNullable<Values["elsewhere"]>,
): Words {
  const { hosts } = app.overview();
  const machine = hosts.find(({ environmentId }) => environmentId === project.environmentId)?.label;
  return [
    text.trim() === ""
      ? count(files, "file")
      : `“${shorten(text.trim().split("\n")[0]!, VALUES - 3)}”`,
    `in ${project.title}${hosts.length > 1 && machine ? ` on ${machine}` : ""}, ^O`,
  ];
}

export function drawValues(surface: Surface, app: App, values: Values): void {
  const { project, why, workspace, group, several, permissions, refused } = values;
  const { width, height } = surface;
  const { threads, hosts } = app.overview();
  const here = hosts.find(({ environmentId }) => environmentId === project?.environmentId);
  // What only the machine knows. Without it nothing is on its way, so "Loading" would never end.
  const unknown: Words =
    here?.phase === "connected"
      ? ["Loading", ""]
      : ["not known", `until ${here?.label ?? "its machine"} is connected`];
  const none = noProject(app);
  const isPlaced = values.isPlaced && hosts.length > 1;
  const rows: ReadonlyArray<readonly [name: string, ...Words]> = [
    [
      "Project",
      project?.title ?? none[0],
      project === null
        ? none[1]
        : [
            // The same project can be on several machines.
            here && !isPlaced ? `on ${here.label}` : null,
            why !== project.path ? folderHint(app, project) : null,
            why,
          ]
            .filter(Boolean)
            .join(", "),
    ],
    ...(project?.scratch ? [] : [["Workspace", ...workspace] as const]),
    ...(group === null ? [] : [["Group", group, ""] as const]),
    several.length > 1
      ? ["Models", `${several.length} of them`, several.join(", ")]
      : ["Model", ...modelWords(values, unknown)],
    ["Permissions", ...permissionWords(permissions, unknown)],
    ...(values.elsewhere ? [["Not sent", ...elsewhereWords(app, values.elsewhere)] as const] : []),
    ...(values.isPlan ? [["Mode", "Plan", "it only plans until you say go"] as const] : []),
  ];
  const where = () => {
    if (!here) return "";
    if (here.phase !== "connected") return here.problem ?? `Connecting to ${here.label}`;
    if (threads.length === 0) return `Connected to ${here.label}. There are no threads yet.`;
    return isPlaced ? "On the machine with the most free room." : "";
  };
  const y = Math.max(0, Math.floor((height - rows.length - 5) / 2));
  surface.text(3, y, [bold("What should the agent do?")]);
  if (refused === null) surface.text(3, y + 1, where(), QUIET, width - 4);
  else surface.text(3, y + 1, `It did not start. ${refused}`, { ink: "failed" }, width - 4);
  rows.forEach(([name, value, about], index) => {
    surface.text(
      3,
      y + 3 + index,
      [quiet(padded(name, NAMES)), { text: padded(`${value} `, VALUES) }, quiet(about)],
      undefined,
      width - 4,
    );
  });
  surface.text(3, y + 4 + rows.length, [bold("^O"), quiet(" changes any of these")]);
  // Where nobody has worked with T3 yet. Later there is nothing to miss.
  const isFirst =
    here?.phase === "connected" &&
    app.client.older.get().count === 0 &&
    !threads.some(({ ref }) => ref.environmentId === here.environmentId);
  if (isFirst && app.table.find("earlier.open"))
    paragraph(EARLIER, width - 4, { style: QUIET }).forEach((line, index) =>
      surface.line(y + 6 + rows.length + index, line),
    );
  surface.hit({ x: 0, y: y + 3, width, height: rows.length }, (event) => {
    if (event.action !== "press") return false;
    app.table.run("app.options");
    return true;
  });
}
