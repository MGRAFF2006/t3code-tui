/** The screens of the approved design where the agent asks for something. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { Request } from "../../client/types.ts";
import { at, behind, createScene, entry, type Scene } from "./scene.ts";
import { agent, working, you } from "./scenes.ts";

export const COMMAND =
  "ssh backup 'zfs list -H -t snapshot -o name tank | ./check-backup.sh --since 2026-12-27 --strict'";
export const approvalRequest = (patch: Partial<Extract<Request, { kind: "approval" }>> = {}) => ({
  kind: "approval" as const,
  id: RuntimeRequestId.make("approval-1"),
  title: "Run this command?",
  loading: false,
  detail: COMMAND,
  reason: "in ~/homelab, on proxmox",
  blocked: null,
  decisions: [
    { id: "accept" as const, label: "Approve", project: false, warning: null },
    {
      id: "acceptForSession" as const,
      label: "Always allow this session",
      project: false,
      warning: null,
    },
    { id: "decline" as const, label: "Decline", project: false, warning: null },
  ],
  ...patch,
});
/** Also what `redirect` in the design shows, once somebody types. */
export const approval = (...requests: ReadonlyArray<Request>): Scene =>
  createScene(
    [
      you(
        "03:12",
        "The nightly backup check on proxmox fails since the ZFS upgrade. Please find the reason and repair it.",
        "1",
      ),
      behind(
        entry("work", "03:12", {
          label: "Read 4 files, ran 7 commands",
          startedAt: at("03:12"),
          endedAt: at("03:14:05"),
          run: "1",
        }),
      ),
      agent(
        "03:14",
        `The check compares snapshot names, and the new ZFS version writes them with a time zone. Two snapshots are therefore reported as missing although they exist:

- \`tank/vm@auto-2026-12-28_0300_CET\`
- \`tank/media@auto-2026-12-28_0300_CET\`

I have changed the pattern in \`check-backup.sh\`. To prove it I need one real run against the backup host.`,
        "1",
      ),
    ],
    {
      thread: { ...working, requests: requests.length > 0 ? requests : [approvalRequest()] },
      row: { status: "approval", updatedAt: at("20:49") },
    },
  );

export const question = (): Scene =>
  createScene(
    [
      you(
        "13:55",
        "Put the training times on the start page, sorted by day. Kinder, Jugend und Erwachsene getrennt.",
        "1",
      ),
      behind(
        entry("work", "13:55", {
          label: "Read 9 files, ran 1 command",
          startedAt: at("13:55"),
          endedAt: at("13:55:51"),
          run: "1",
        }),
      ),
      agent(
        "13:56",
        "The times are already in `content/training.json`, so the page needs no new data. The dates are written in three different ways across the site, and I would like to use one of them everywhere.",
        "1",
      ),
    ],
    {
      thread: {
        ...working,
        requests: [
          {
            kind: "question",
            id: RuntimeRequestId.make("question-1"),
            blocked: null,
            dismissible: true,
            questions: [
              {
                id: "format",
                header: "Date format",
                text: "Which date format should the training calendar use?",
                options: [
                  {
                    value: "Mo, 12.01.2026",
                    label: "Mo, 12.01.2026",
                    description: "the usual form in German",
                  },
                  {
                    value: "2026-01-12",
                    label: "2026-01-12",
                    description: "sorts well, unusual for parents",
                  },
                  {
                    value: "Montag, 12. Januar",
                    label: "Montag, 12. Januar",
                    description: "friendly, but long on phones",
                  },
                ],
                multiple: false,
                freeText: true,
                required: true,
              },
              {
                id: "groups",
                header: "Groups",
                text: "Which groups get their own colour?",
                options: ["Kinder", "Jugend", "Erwachsene"].map((label) => ({
                  value: label,
                  label,
                  description: "",
                })),
                multiple: true,
                freeText: false,
                required: true,
              },
              {
                id: "note",
                header: "Note",
                text: "Is there anything else to know?",
                options: [],
                multiple: false,
                freeText: true,
                required: false,
              },
            ],
          },
        ],
      },
      row: { status: "input", updatedAt: at("20:56") },
    },
  );

const asking = (request: Request): Scene =>
  createScene(
    [
      you("20:55", "Push the image to the registry.", "1"),
      entry("message", "20:56", { text: "I need to sign in first.", run: "1" }),
    ],
    {
      thread: { running: true, runningSince: at("20:55"), requests: [request] },
      row: { status: "input", updatedAt: at("20:56") },
    },
  );

export const secret = (): Scene =>
  asking({
    kind: "secret",
    id: RuntimeRequestId.make("secret"),
    label: "Sign in to the registry",
    reason: "To push the image. A token comes from https://registry.example.org/tokens.",
    url: "https://registry.example.org/tokens",
    note: "Kept out of chat, in a private file this agent's commands can read for 24 hours.",
    blocked: null,
    fields: [
      { name: "user", label: "User name", placeholder: null, secret: false, optional: false },
      { name: "token", label: "Token", placeholder: "rt_…", secret: true, optional: false },
      {
        name: "note",
        label: "Name of this machine",
        placeholder: null,
        secret: false,
        optional: true,
      },
    ],
  });

export const report = (): Scene =>
  asking({
    kind: "feedback",
    id: RuntimeRequestId.make("report"),
    title: "The preview tab does not open",
    text: "Expected: A tab with the page\nActual: An error after a second\nWorkaround: curl",
    conversation:
      "Expected: A tab with the page\nActual: An error after a second\nWorkaround: curl\n\n1 turn\nYou\nOpen the display page and look at it.",
    blocked: null,
  });
