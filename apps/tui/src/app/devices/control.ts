/** What can be set on a running device without seeing it, and a picture of its screen for the message. */
import type { DeviceAction, DeviceSettings } from "../../client/areas/devices/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { addressOf, NO_ADDRESS } from "../browser/tab.ts";
import { toBoxIfHere } from "../to-box.ts";
import type { App, PickRow } from "../types.ts";
import { devicesOf } from "./known.ts";
import type { OnMachine } from "./page.ts";

const SIZES = {
  small: "small",
  default: "usual",
  large: "large",
  "extra-large": "very large",
} as const;
const SWITCHES = [
  ["reduceMotion", "Less motion"],
  ["increaseContrast", "More contrast"],
  ["reduceTransparency", "Less see-through"],
  ["showBorders", "Borders of buttons"],
  ["voiceOver", "VoiceOver"],
  ["networkEnabled", "Network"],
] as const;
const COLOURS = {
  none: "as they are",
  grayscale: "grey",
  "red-green": "red and green, protanopia",
  "green-red": "green and red, deuteranopia",
  "blue-yellow": "blue and yellow, tritanopia",
} as const;
const WAYS = {
  portrait: "upright",
  landscape_left: "on its left side",
  landscape_right: "on its right side",
  portrait_upside_down: "upside down",
} as const;

/** `52.52, 13.40` */
function placeOf(text: string): { readonly latitude: number; readonly longitude: number } | null {
  const [, north, east] = /^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/u.exec(text) ?? [];
  const [latitude, longitude] = [Number(north), Number(east)];
  return north !== undefined && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
}

export async function openControl(app: App, { host, device }: OnMachine): Promise<void> {
  const { id, hostId, name, platform } = device;
  const devices = devicesOf(app, host.environmentId);
  const read = await app.busy(`Asking ${name}`, devices.settings(id, hostId));
  if (!read.ok) {
    app.fail(read.message);
    return;
  }
  let set: DeviceSettings = read.settings;
  /** `back` is what ^Z does. */
  const changing = (action: DeviceAction, say: string, back: DeviceAction | null) => {
    const send = async (what: DeviceAction) => {
      const done = await devices.change(id, hostId, what);
      if (done.ok) set = done.settings;
      app.redraw();
      return done.ok ? ({ ok: true } as const) : done;
    };
    return [
      () => send(action),
      {
        busy: `Telling ${name}`,
        say: back === null ? `${say}.` : `${say}. ^Z undoes`,
        ...(back !== null && { undo: () => send(back) }),
      },
    ] as const;
  };
  const change = (action: DeviceAction, say: string, back: DeviceAction | null = null) =>
    app.act(...changing(action, say, back));
  /** What was typed for it stays in the line when it is refused. */
  const enter = (action: DeviceAction, say: string) => app.enter(...changing(action, say, null));
  const choose = <Value extends string>(
    title: string,
    values: Readonly<Record<Value, string>>,
    take: (value: Value, words: string) => void,
  ) =>
    app.open({
      kind: "choose",
      title,
      answers: (Object.keys(values) as Array<Value>).map((value, index) => ({
        key: String(index + 1),
        label: values[value],
        run: () => take(value, values[value]),
      })),
    });
  const ask = (
    title: string,
    about: string,
    placeholder: string,
    text: string,
    take: (text: string) => string | null | Promise<string | null>,
  ) =>
    app.open({
      kind: "ask",
      title,
      about,
      placeholder,
      text,
      enter: "do it",
      run: (typed) => take(typed.trim()),
    });
  const row = (key: string, title: string, right: string, run: () => void): PickRow => ({
    key,
    title,
    right,
    run,
  });

  const rows = (): ReadonlyArray<PickRow> => {
    const { appearance, textSize, colorFilter, location, app: front } = set;
    return [
      ...(appearance
        ? [
            row("appearance", "Light or dark", appearance, () => {
              const next = appearance === "dark" ? "light" : "dark";
              void change({ type: "setAppearance", value: next }, `${name} is ${next}`, {
                type: "setAppearance",
                value: appearance,
              });
            }),
          ]
        : []),
      ...(textSize
        ? [
            row("text", "Size of text", SIZES[textSize], () =>
              choose(
                "Size of text",
                SIZES,
                (value, words) =>
                  void change({ type: "setTextSize", value }, `Text is ${words}`, {
                    type: "setTextSize",
                    value: textSize,
                  }),
              ),
            ),
          ]
        : []),
      ...SWITCHES.flatMap(([setting, title]) => {
        const value = set[setting];
        return value === undefined
          ? []
          : [
              row(
                setting,
                title,
                value ? "on" : "off",
                () =>
                  void change(
                    { type: "setToggle", setting, value: !value },
                    `${title}: ${value ? "off" : "on"}`,
                    {
                      type: "setToggle",
                      setting,
                      value,
                    },
                  ),
              ),
            ];
      }),
      ...(colorFilter
        ? [
            row("colours", "Colours", COLOURS[colorFilter], () =>
              choose(
                "Colours",
                COLOURS,
                (value, words) =>
                  void change({ type: "setColorFilter", value }, `Colours: ${words}`, {
                    type: "setColorFilter",
                    value: colorFilter,
                  }),
              ),
            ),
          ]
        : []),
      ...(platform === "android"
        ? [
            row("turn", "Turn it", "", () =>
              choose(
                "Which way?",
                WAYS,
                (value, words) =>
                  void change({ type: "setOrientation", value }, `${name} is ${words}`),
              ),
            ),
          ]
        : []),
      row(
        "place",
        "Where it thinks it is",
        location ? `${location.latitude}, ${location.longitude}` : "",
        () =>
          ask(
            "Where it thinks it is",
            "Degrees north and east. Empty: no made-up place any more.",
            "51.1657, 10.4515",
            location ? `${location.latitude}, ${location.longitude}` : "",
            (text) => {
              const place = placeOf(text);
              if (text !== "" && place === null)
                return "Write two numbers, such as 51.1657, 10.4515.";
              return place
                ? enter({ type: "setLocation", ...place }, `${name} is at ${text}`)
                : enter({ type: "clearLocation" }, "It has no made-up place any more");
            },
          ),
      ),
      row("open", "Open an address", "", () =>
        ask(
          "Open an address",
          "A page, or a link into an app.",
          "https://example.org or myapp://page",
          "",
          (text) => {
            const url = addressOf(text);
            if (url === null) return NO_ADDRESS;
            return enter({ type: "openUrl", url }, `${name} opens it`);
          },
        ),
      ),
      row("start", "Start an app", "", () =>
        ask("Start an app", "By its id.", "com.example.app", front?.id ?? "", (appId) => {
          if (appId === "") return "Write the id of the app.";
          return enter({ type: "launchApp", appId }, `${appId} is started`);
        }),
      ),
      ...(front
        ? [
            row(
              "end",
              "End the app in front",
              front.name ?? front.id,
              () =>
                void change(
                  { type: "terminateApp", appId: front.id },
                  `${front.name ?? front.id} is ended`,
                ),
            ),
          ]
        : []),
    ];
  };
  app.open({
    kind: "pick",
    title: `Set on ${name}`,
    placeholder: "What?",
    enter: "change",
    empty: "Nothing here is called that.",
    rows: (query) => {
      const typed = query.trim().toLowerCase();
      return rows().filter(({ title }) => title.toLowerCase().includes(typed));
    },
  });
}

export async function pictureOfDevice(
  app: App,
  { host, device }: OnMachine,
  ref: ThreadRef,
): Promise<void> {
  const { id, hostId, name } = device;
  const isHere = app.here();
  const taken = await app.busy(
    `Taking a picture of ${name}`,
    devicesOf(app, host.environmentId).picture(id, hostId),
  );
  if (!taken.ok) {
    app.fail(taken.message);
    return;
  }
  const handle = app.client.open(ref);
  const file = `${name.replace(/[^\w.-]+/gu, "-")}.png`;
  const added = await handle.draft.attach({ name: file, bytes: taken.bytes });
  handle.close();
  if (added.ok) toBoxIfHere(app, ref, "The picture is in your next message.", isHere);
  else app.fail(added.message);
}
