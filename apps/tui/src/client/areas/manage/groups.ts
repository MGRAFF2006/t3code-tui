/** What belongs to a group as a whole. Its members on every machine each carry a copy of it. */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  threadGroupEditTargets,
  threadGroupIcons,
} from "@t3tools/client-runtime/state/thread-groups";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { projectMonogram } from "@t3tools/shared/projectMonogram";
import type { Asker } from "../../ask.ts";
import { commandResult, done, failure } from "../../errors.ts";
import type { Result, ThreadRef } from "../../types.ts";

const QUIET = { reportFailure: false } as const;
const NOT_THERE = "This group is not there any more.";

export interface GroupArea {
  /**
   * For every member on every connected machine. T3 keeps the colour in the group's icon, so a group without one gets the
   * first letters of its name.
   */
  colorGroup(id: string, color: ProjectIconColor): Promise<Result>;
  /**
   * The members in the section where `member` stands, all together. A group stays at the place of its first member, so a
   * step is one move; only the way to the bottom takes one for each. If one of those fails, the answer says how far it came.
   */
  moveGroup(member: ThreadRef, to: "up" | "down" | "top" | "bottom"): Promise<Result>;
  /** Every member leaves, also settled and snoozed ones. The threads stay. */
  disbandGroup(id: string): Promise<Result>;
}

export function createGroups(services: Asker) {
  const { atoms, registry, hostLabel } = services;
  const membersOf = (id: string) =>
    threadGroupEditTargets(registry.get(atoms.threadShells.threadShellsAtom), id);

  const groupsOff = (environmentId: EnvironmentId): string | null => {
    const config = registry.get(atoms.server.configValueAtom(environmentId));
    return config?.environment.capabilities.threadGroups !== true
      ? `T3 on ${hostLabel(environmentId)} is too old for groups.`
      : config.settings.threadGroupsEnabled
        ? null
        : `Thread groups are off on ${hostLabel(environmentId)}. Turn them on in its settings.`;
  };
  const putInGroup = async (
    threads: ReadonlyArray<EnvironmentThreadShell>,
    group: ThreadGroup | null | ((now: ThreadGroup | null) => ThreadGroup | null),
  ): Promise<Result> => {
    for (const { environmentId } of threads) {
      const off = groupsOff(environmentId);
      if (off !== null) return failure(off);
    }
    for (const thread of threads) {
      const result = commandResult(
        await runAtomCommand(
          registry,
          atoms.commands.setGroup,
          {
            environmentId: thread.environmentId,
            input: {
              threadId: thread.id,
              group: typeof group === "function" ? group(thread.group ?? null) : group,
              expectedGroup: thread.group ?? null,
            },
          },
          QUIET,
        ),
        hostLabel(thread.environmentId),
        "The group could not be changed.",
      );
      if (!result.ok) return result;
    }
    return done;
  };

  const area: Omit<GroupArea, "moveGroup"> = {
    colorGroup: async (id, color) => {
      const members = membersOf(id);
      const first = members[0]?.group;
      if (!first) return failure(NOT_THERE);
      const icon = threadGroupIcons(members).get(id);
      if (icon?.kind === "emoji")
        return failure("This group has an emoji as its icon, and an emoji has no colour.");
      const colored = icon
        ? { ...icon, color }
        : { kind: "monogram" as const, text: projectMonogram(first.name), color };
      return putInGroup(members, (now) => now && { ...now, icon: colored });
    },
    disbandGroup: async (id) => {
      const members = membersOf(id);
      return members.length === 0 ? failure(NOT_THERE) : putInGroup(members, null);
    },
  };
  return { putInGroup, membersOf, area };
}
