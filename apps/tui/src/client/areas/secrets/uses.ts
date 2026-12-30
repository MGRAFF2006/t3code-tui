import type { ServerSettings } from "@t3tools/contracts/settings";
import { isSecretReference } from "@t3tools/contracts/settingsSecretValue";

/** The parts of the settings that can name a secret, and what one entry of each is called. */
const PLACES: ReadonlyArray<{
  readonly key: keyof ServerSettings;
  readonly title: string;
}> = [
  { key: "providerInstances", title: "Agent" },
  { key: "sourceControlHosts", title: "Source control" },
  { key: "usageLimitSources", title: "Usage limits" },
  { key: "textGenerators", title: "Text generator" },
  { key: "easDeviceHosts", title: "Devices" },
  { key: "simlockDeviceHosts", title: "Devices" },
  { key: "cloudSpeechCredentials", title: "Voice" },
];

const nameOf = (entry: unknown, key: string): string => {
  if (typeof entry !== "object" || entry === null) return key;
  const { displayName, label } = entry as { displayName?: unknown; label?: unknown };
  return typeof displayName === "string" ? displayName : typeof label === "string" ? label : key;
};

/** Every place inside `value` that names a secret of this source, by the last name on the way there. */
function fields(value: unknown, source: string, name: string): ReadonlyArray<string> {
  if (isSecretReference(value)) return value.provider === source ? [name] : [];
  if (typeof value !== "object" || value === null) return [];
  // Variables stand in a list, each with its name beside the value.
  const own = "name" in value && typeof value.name === "string" ? value.name : null;
  return Object.entries(value).flatMap(([key, inner]) =>
    fields(inner, source, key === "value" && own !== null ? own : key),
  );
}

/** What reads from a source. The web app finds the same with the forms of its pages (`SecretsSettings.logic.ts`). */
export const usersOf = (settings: ServerSettings, source: string): ReadonlyArray<string> =>
  PLACES.flatMap(({ key, title }) =>
    Object.entries((settings[key] ?? {}) as Record<string, unknown>).flatMap(([id, entry]) =>
      isSecretReference(entry)
        ? fields(entry, source, `${title} · ${id}`)
        : fields(entry, source, "").map(
            (field) =>
              `${Array.isArray(settings[key]) ? nameOf(entry, title) : nameOf(entry, id)} · ${field}`,
          ),
    ),
  );
