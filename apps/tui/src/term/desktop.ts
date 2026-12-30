/**
 * Notifications of the desktop itself, for terminals that have none. Only on the machine with the screen: over SSH they
 * would appear where nobody sits.
 */
import type { Env } from "./capabilities.ts";
import { openBus, socketOf, toBus, type Call, type Value } from "./dbus.ts";
import { notifyWithMac } from "./programs.ts";
import { NAME as ANNOUNCER } from "../name.ts";

export interface Desktop {
  readonly kind: "desktop" | "macos";
  readonly notify: (title: string, body: string, id: string) => void;
  /** Takes back what is still there. */
  readonly clear: () => void;
  readonly stop: () => void;
}
export type OpenDesktop = (
  env: Env,
  on: { readonly click: (id: string) => void; readonly gone: () => void },
) => Promise<Desktop | null>;

const NAME = "org.freedesktop.Notifications";
const toDesktop = (member: string, signature = "", values: ReadonlyArray<Value> = []): Call => ({
  to: NAME,
  path: "/org/freedesktop/Notifications",
  interface: NAME,
  member,
  signature,
  values,
});
const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const openDesktop: OpenDesktop = async (env, on) => {
  if (env.SSH_CONNECTION || env.SSH_TTY || env.SSH_CLIENT) return null;
  // oxlint-disable-next-line t3code/no-global-process-runtime -- no Effect in this layer
  if (process.platform === "darwin")
    return { kind: "macos", notify: notifyWithMac, clear: () => {}, stop: () => {} };
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return null;
  const path = env.DBUS_SESSION_BUS_ADDRESS
    ? socketOf(env.DBUS_SESSION_BUS_ADDRESS)
    : env.XDG_RUNTIME_DIR
      ? `${env.XDG_RUNTIME_DIR}/bus`
      : null;
  const uid = process.getuid?.();
  if (path === null || uid === undefined) return null;

  /** The desktop's number of each notification that is still there, by ours. */
  const shown = new Map<string, number>();
  /** One after the other, so that a newer one knows which it replaces. */
  let last: Promise<unknown> = Promise.resolve();
  const bus = await openBus(path, uid, {
    gone: on.gone,
    signal: ({ member, values }) => {
      const id = [...shown].find(([, number]) => number === values[0])?.[0];
      if (id === undefined) return;
      if (member === "ActionInvoked") on.click(id);
      if (member === "NotificationClosed") shown.delete(id);
    },
  });
  if (bus === null) return null;
  const [owned, startable] = await Promise.all([
    bus.call(toBus("NameHasOwner", "s", [NAME])),
    bus.call(toBus("ListActivatableNames")),
  ]);
  const names = startable?.[0];
  if (owned?.[0] !== true && !(Array.isArray(names) && names.includes(NAME))) {
    bus.close();
    return null;
  }
  void bus.call(toBus("AddMatch", "s", [`type='signal',sender='${NAME}',interface='${NAME}'`]));
  let abilities: Promise<ReadonlyArray<Value | boolean> | null> | null = null;

  const clear = () => {
    for (const number of shown.values())
      void bus.call(toDesktop("CloseNotification", "u", [number]));
    shown.clear();
  };
  return {
    kind: "desktop",
    notify: (title, body, id) => {
      last = last.then(async () => {
        const list = (await (abilities ??= bus.call(toDesktop("GetCapabilities"))))?.[0];
        const can = (ability: string) => Array.isArray(list) && list.includes(ability);
        const answer = await bus.call(
          toDesktop("Notify", "susssasa{sv}i", [
            ANNOUNCER,
            shown.get(id) ?? 0,
            "",
            title,
            can("body-markup") ? escaped(body) : body,
            can("actions") && id !== "" ? ["default", "Open"] : [],
            [],
            -1,
          ]),
        );
        if (typeof answer?.[0] === "number") shown.set(id, answer[0]);
      });
    },
    clear,
    stop: () => {
      // A click on one of ours would lead nowhere from now on.
      clear();
      bus.close();
    },
  };
};
