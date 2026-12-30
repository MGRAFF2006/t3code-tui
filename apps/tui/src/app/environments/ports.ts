/** Ports of another machine on this computer, for its dev servers. */
import type { Machine } from "../../client/areas/machines/types.ts";
import { browse } from "../browse.ts";
import type { App, PickRow } from "../types.ts";

export function openPorts(
  app: App,
  { environmentId, label }: Pick<Machine, "environmentId" | "label">,
  text = "",
): void {
  const ports = app.client.forwards(environmentId);
  const stop = ports.subscribe(() => app.redraw("data"));
  const start = (port: number) =>
    void app.busy(`Opening port ${port} of ${label}`, ports.start(port)).then((done) => {
      if (done.ok) app.say(`Port ${port} of ${label} is ${done.localAddress} here.`);
      else {
        // The number is there again, to be put right.
        if (app.isFree()) openPorts(app, { environmentId, label }, String(port));
        app.fail(done.message);
      }
    });
  const openPort = (port: number, address: string, problem: string | null) =>
    app.open({
      kind: "choose",
      title: `Port ${port} of ${label}`,
      text: [
        `Here it is ${address}, until this program ends. Every program of yours on this computer can use it, also a page in the browser.`,
        problem,
      ]
        .filter(Boolean)
        .join(" "),
      answers: [
        { key: "b", label: "Open it in the browser", run: () => browse(app, address) },
        { key: "c", label: "Copy the address", run: () => app.copy(address, "Address") },
        {
          key: "x",
          label: "Close it",
          run: () => void app.act(() => ports.stop(port), { say: `Port ${port} is closed here.` }),
        },
      ],
    });

  app.open({
    kind: "pick",
    title: `Ports of ${label} on this computer`,
    placeholder: "A port, or part of a program's name",
    text,
    enter: "open",
    get empty() {
      return (
        ports.get().unavailable ??
        "T3 there has started nothing that listens. Write the port of another program to open it."
      );
    },
    rows: (query): ReadonlyArray<PickRow> => {
      const { unavailable, forwards, listening } = ports.get();
      if (unavailable !== null) return [];
      const typed = query.trim().toLowerCase();
      const open = new Set(forwards.map(({ port }) => port));
      const wanted = /^\d{1,5}$/u.test(typed) ? Number(typed) : null;
      const isKnown = (port: number) =>
        open.has(port) || listening.some((each) => each.port === port);
      return [
        ...forwards.map(({ port, localAddress, state, problem }) => ({
          key: `open:${port}`,
          title: String(port),
          bold: true,
          note: localAddress,
          right: state === "open" ? "open here" : (problem ?? "does not get through"),
          run: () => openPort(port, localAddress, problem),
        })),
        ...listening
          .filter(({ port }) => !open.has(port))
          .map(({ port, program }) => ({
            key: `there:${port}`,
            title: String(port),
            note: program ?? "",
            right: "listens there",
            run: () => start(port),
          })),
      ]
        .filter(({ title, note }) => `${title} ${note}`.toLowerCase().includes(typed))
        .concat(
          wanted !== null && wanted > 0 && wanted < 65_536 && !isKnown(wanted)
            ? [
                {
                  key: "typed",
                  title: String(wanted),
                  note: "",
                  right: "T3 did not start what listens there",
                  run: () => start(wanted),
                },
              ]
            : [],
        );
    },
    closed: () => {
      // What was chosen still needs them for a moment.
      const stopWaiting = app.whenFree(() => {
        stopWaiting();
        stop();
        ports.close();
      });
    },
  });
}

/** From anywhere: asks of which machine only if there are several. */
export function openAnyPorts(app: App): void {
  const machines = app.overview().hosts.filter(({ phase }) => phase === "connected");
  const [only, ...others] = machines;
  if (!only) app.fail("No machine is connected.");
  else if (others.length === 0) openPorts(app, only);
  else
    app.open({
      kind: "pick",
      title: "Ports of which machine?",
      placeholder: "Type to filter",
      rows: (query) =>
        machines
          .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
          .map((machine) => ({
            key: machine.environmentId,
            title: machine.label,
            run: () => openPorts(app, machine),
          })),
    });
}
