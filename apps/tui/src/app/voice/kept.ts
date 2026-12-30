/** What T3 leaves to each client about speech: where it is worked out, for each machine, and how. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  VoiceDirection,
  VoicePlace,
  VoicePlaceId,
  VoiceWord,
} from "../../client/areas/voice/types.ts";
import { keptOpen } from "../kept-open.ts";
import { connectedHosts } from "../machine-list.ts";
import type { App } from "../types.ts";

export const voiceOf = keptOpen((app, environmentId) => app.client.voice(environmentId));

export interface VoiceChoices {
  /** Nothing is sent from a machine that is not in here: the person was not told yet where it goes. */
  readonly dictate: Readonly<Record<string, VoicePlaceId>>;
  /** `model` and `voice` null: those the place begins with. */
  readonly aloud: Readonly<
    Record<
      string,
      {
        readonly place: VoicePlaceId;
        readonly model: string | null;
        readonly voice: string | null;
      }
    >
  >;
  readonly speed: number;
  readonly skipCode: boolean;
  /** `auto`, or a code such as `de`. */
  readonly language: string;
  readonly words: ReadonlyArray<VoiceWord>;
  /** Somebody was told that the microphone is that of another computer, and wants it. */
  readonly overSsh: boolean;
}
const NAME = "voice";
const NONE: VoiceChoices = {
  dictate: {},
  aloud: {},
  speed: 1,
  skipCode: true,
  language: "auto",
  words: [],
  overSsh: false,
};

export function choices(app: App): VoiceChoices {
  try {
    return { ...NONE, ...(JSON.parse(app.kept.read(NAME) ?? "{}") as Partial<VoiceChoices>) };
  } catch {
    return NONE;
  }
}
export function choose(app: App, next: Partial<VoiceChoices>): void {
  const problem = app.kept.write(NAME, JSON.stringify({ ...choices(app), ...next }));
  if (problem !== null) app.fail(problem);
}
export const chosenPlace = (app: App, id: EnvironmentId): VoicePlace | null => {
  const wanted = choices(app).dictate[id];
  return (
    voiceOf(app, id)
      .get()
      .toText.find((place) => place.id === wanted) ?? null
  );
};

/** The same words before it is sent, while it runs and in the settings. */
export const goesTo = ({ goes }: Pick<VoicePlace, "goes">, direction: VoiceDirection): string =>
  goes.provider === null
    ? `to ${goes.host}, turned into ${direction === "to text" ? "text" : "speech"} there`
    : `to ${goes.provider} in the cloud`;
/** `To homelab-dev, turned into text there`, as a row. */
export const goesUp = (...of: Parameters<typeof goesTo>): string => `T${goesTo(...of).slice(1)}`;

/** With several machines a question says for which one the answer holds. */
export const forWhich = (app: App, id: EnvironmentId): string => {
  const hosts = connectedHosts(app);
  const host = hosts.find(({ environmentId }) => environmentId === id);
  return hosts.length > 1 && host ? ` on ${host.label}` : "";
};
export const CHANGED_LATER = "Nowhere else. “Speech settings” in ^K changes it";
