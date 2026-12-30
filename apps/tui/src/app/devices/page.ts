/** Phones and tablets, real or simulated, that agents on the machines can use. */
import type { Device } from "../../client/areas/devices/types.ts";
import type { Host, ThreadRef, ThreadRow } from "../../client/types.ts";
import { inked, paragraph, quiet } from "../../ui/blocks/text.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { icon } from "../../ui/icons.ts";
import { row } from "../conversation/rows.ts";
import { openView } from "../browser/view.ts";
import { count } from "../format.ts";
import { keptOpen } from "../kept-open.ts";
import { createMachineList } from "../machine-list.ts";
import { refused } from "../rights.ts";
import type { App, HintEntry, Page } from "../types.ts";

export interface OnMachine {
  readonly host: Host;
  readonly device: Device;
}
export interface DevicesPage extends Page {
  readonly device: () => OnMachine | null;
  readonly hosts: () => ReadonlyArray<Host>;
}

export const devicesOf = keptOpen((app, environmentId) => app.client.devices(environmentId));

/** Gives it to the thread, which starts it, and shows that thread where one can see the screen. */
async function show(app: App, { host, device }: OnMachine, ref: ThreadRef): Promise<void> {
  const { id, hostId, name, state } = device;
  const done = await app.act(() => devicesOf(app, host.environmentId).open(ref, id, hostId), {
    busy: state === "off" ? `Starting ${name}, which can take minutes` : `Opening ${name}`,
  });
  if (done) openView(app, ref);
}

export function chooseThread(app: App, about: OnMachine): void {
  const { host, device } = about;
  if (refused(app, host.environmentId, "orchestration:operate")) return;
  const threads = () =>
    app
      .overview()
      .threads.filter(
        ({ ref, shelf }) => ref.environmentId === host.environmentId && shelf === "active",
      );
  const current = app.openKey();
  const first = (row: ThreadRow) => (row.key === current ? 0 : 1);
  app.open({
    kind: "pick",
    title: `Which thread gets ${device.name}?`,
    placeholder: "Type to filter threads",
    enter: device.state === "off" ? "start it there" : "open it there",
    empty: `${host.label} has no thread that could use it.`,
    rows: (query) =>
      threads()
        .filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()))
        .toSorted((one, other) => first(one) - first(other))
        .map(({ key, title, projectTitle, ref }) => ({
          key,
          title,
          note: projectTitle,
          run: () => void show(app, about, ref),
        })),
  });
}

export function openSources(app: App, hosts: ReadonlyArray<Host>): void {
  app.open({
    kind: "text",
    title: "Where devices come from",
    status: "",
    foot: () => "New ones are added in T3 Code in the browser, under Settings, Devices.",
    lines: (width) =>
      hosts.flatMap((host) => {
        const { sources, unavailable } = devicesOf(app, host.environmentId).get();
        if (unavailable !== null) return paragraph(unavailable, width);
        return sources.flatMap(({ name, problem }) => [
          row(problem === null ? icon("done") : icon("limited"), [
            { text: hosts.length > 1 ? `${host.label}, ${name}` : name },
          ]),
          ...(problem === null ? [] : paragraph([quiet(problem)], width)),
        ]);
      }),
  });
}

export function createDevicesPage(app: App): DevicesPage {
  const keyOf = ({ host, device }: OnMachine) =>
    `${host.environmentId}:${device.hostId}:${device.id}`;
  const userOf = ({ openIn }: Device) => (openIn ? (app.rowOf(openIn)?.title ?? "a thread") : null);
  const rowOf = (each: OnMachine): Item => {
    const { name, state, system, physical } = each.device;
    return {
      kind: "row",
      key: keyOf(each),
      icon: state === "on" ? icon("working") : state === "starting" ? icon("waiting") : null,
      title: physical ? `${name}, a real one` : name,
      tone: state === "off" ? "quiet" : "normal",
      columns: [
        quiet(system ?? ""),
        state === "off"
          ? quiet("off")
          : state === "starting"
            ? quiet("starting")
            : { text: userOf(each.device) === null ? "free" : "in use" },
      ],
    };
  };
  const list = createMachineList(app, {
    id: "devices",
    entries: (host) => {
      const { loading, unavailable, devices } = devicesOf(app, host.environmentId).get();
      return {
        words:
          unavailable ??
          (loading
            ? "asking"
            : devices.length === 0
              ? "no devices. m says where they come from"
              : null),
        items: devices.map((device) => rowOf({ host, device })),
      };
    },
    enter: () => enter(),
  });
  const all = (): ReadonlyArray<OnMachine> =>
    list.hosts().flatMap((host) =>
      devicesOf(app, host.environmentId)
        .get()
        .devices.map((device) => ({ host, device })),
    );
  const device = () => all().find((each) => keyOf(each) === list.mark()) ?? null;
  const enter = () => {
    const now = device();
    if (!now) return;
    if (now.device.openIn) openView(app, now.device.openIn);
    else chooseThread(app, now);
  };

  return {
    key: "devices",
    device,
    hosts: list.hosts,
    title: () => ({ text: "Devices", ...list.where() }),
    places: () => ["devices", "read"],
    marked: () => [...(device() ? ["device"] : []), "devices"],
    hints: (): ReadonlyArray<HintEntry> => {
      const now = device();
      return [
        "page.step",
        ...(now
          ? [{ id: "page.enter", label: now.device.openIn ? "see it" : "give it a thread" }]
          : []),
        "app.menu",
        "page.back",
      ];
    },
    status: () => {
      const devices = all();
      return {
        left: [],
        right: devices.length > 0 ? [quiet(count(devices.length, "device"))] : [],
      };
    },
    body: list.body,
    moves: {
      ...list.moves,
      copy: () => {
        const now = device();
        if (now) app.copy(now.device.name, "Name");
      },
    },
    foot: () => {
      const now = device();
      if (!now) return [];
      const { devices: _, sources } = devicesOf(app, now.host.environmentId).get();
      const source = sources.find(({ id }) => id === now.device.hostId)?.name;
      const user = userOf(now.device);
      return [
        user === null ? quiet("No thread has it open") : { text: `Open in ${user}` },
        ...(source ? [quiet(`   ${source}`)] : []),
        ...(now.device.state === "starting" ? [inked("   This can take minutes", "woke")] : []),
      ];
    },
  };
}
