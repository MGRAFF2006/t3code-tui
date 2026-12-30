/** Every area of the program, one line each. The order is that of Ctrl+K. */
import type { Area } from "./types.ts";
import { aboutActions } from "./about/actions.ts";
import { accountActions } from "./accounts/actions.ts";
import { browserActions } from "./browser/actions.ts";
import { checkpointActions } from "./checkpoints/actions.ts";
import { connectActions } from "./connect/actions.ts";
import { conversationActions } from "./conversation/actions.ts";
import { desktopActions } from "./desktop/actions.ts";
import { deviceActions } from "./devices/actions.ts";
import { diffActions } from "./diff/actions.ts";
import { earlierActions } from "./earlier/actions.ts";
import { environmentActions } from "./environments/actions.ts";
import { connectCommands } from "./connect/setup.ts";
import { fileActions } from "./files/actions.ts";
import { gitActions } from "./git/actions.ts";
import { keysActions } from "./keys/sheet.ts";
import { machineActions } from "./machine/actions.ts";
import { newThreadActions } from "./new-thread/actions.ts";
import { optionActions } from "./options/actions.ts";
import { paletteActions } from "./palette/actions.ts";
import { forgeActions } from "./pull-requests/actions.ts";
import { providerActions } from "./providers/actions.ts";
import { scheduleActions } from "./schedule/actions.ts";
import { scriptActions } from "./scripts/actions.ts";
import { settingCommands, settingsActions } from "./preferences/actions.ts";
import { projectActions } from "./projects/actions.ts";
import { cloneCommands } from "./projects/clones.ts";
import { shellActions } from "./shell/actions.ts";
import { moveActions } from "./shell/moves.ts";
import { terminalActions, terminalCommands } from "./terminal/actions.ts";
import { threadActions } from "./threads/actions.ts";
import { archivedActions } from "./threads/archived.ts";
import { detailActions } from "./threads/details.ts";
import { groupActions } from "./threads/groups.ts";
import { copyActions, manageActions } from "./threads/manage.ts";
import { tagActions } from "./threads/tags.ts";
import { toolActions } from "./tools/actions.ts";
import { usageActions } from "./usage/actions.ts";
import { voiceActions } from "./voice/actions.ts";
import { workflowActions } from "./workflows/actions.ts";
import { yearActions } from "./year/actions.ts";

export interface Surroundings {
  readonly columns: () => number;
  /** The folder the program was started in. */
  readonly folder: string | null;
}

export const areas = ({ columns, folder }: Surroundings): ReadonlyArray<Area> => [
  { actions: moveActions },
  // While something is read aloud ^C ends that first.
  { actions: voiceActions },
  { actions: shellActions(columns) },
  { actions: paletteActions },
  { actions: threadActions },
  { actions: manageActions },
  { actions: groupActions },
  { actions: tagActions },
  { actions: detailActions },
  { actions: copyActions },
  { actions: archivedActions },
  { actions: conversationActions },
  { actions: checkpointActions },
  { actions: optionActions },
  { actions: gitActions },
  { actions: terminalActions, more: terminalCommands },
  { actions: diffActions },
  { actions: fileActions },
  { actions: forgeActions },
  { actions: newThreadActions(() => folder) },
  { actions: projectActions, more: cloneCommands },
  { actions: scriptActions },
  { actions: connectActions },
  { actions: environmentActions, more: connectCommands },
  { actions: settingsActions, more: settingCommands },
  { actions: scheduleActions(() => folder) },
  { actions: workflowActions },
  { actions: providerActions },
  { actions: toolActions },
  { actions: accountActions },
  { actions: earlierActions },
  { actions: usageActions },
  { actions: yearActions },
  { actions: browserActions },
  { actions: deviceActions },
  { actions: machineActions },
  { actions: desktopActions },
  { actions: aboutActions },
  { actions: keysActions },
];
