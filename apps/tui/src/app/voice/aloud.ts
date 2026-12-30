/** Reads one answer aloud. What is read of code, tables and links T3 decides, as in its own apps. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { VoicePlace } from "../../client/areas/voice/types.ts";
import type { App } from "../types.ts";
import { choices, choose, goesTo, goesUp, voiceOf } from "./kept.ts";
import { whenKnown } from "./known.ts";
import { pickModel } from "./models.ts";
import { play, type Playing } from "./player.ts";

const playing = new WeakMap<App, Playing>();
export const isReading = (app: App) => playing.has(app);
export const stopReading = (app: App): void => playing.get(app)?.stop();

/** Which place reads. Choosing is the yes to it, so nothing is chosen beforehand. */
export function pickReader(app: App, environmentId: EnvironmentId, then: () => void): void {
  const voice = voiceOf(app, environmentId);
  const now = choices(app).aloud[environmentId]?.place;
  const take = (place: VoicePlace, model: string | null) => {
    choose(app, {
      aloud: { ...choices(app).aloud, [environmentId]: { place: place.id, model, voice: null } },
    });
    then();
  };
  app.open({
    kind: "pick",
    title: "Where are answers turned into speech?",
    placeholder: "The text of the answer goes there, and nowhere else",
    enter: "take it",
    rows: (query) =>
      voice
        .get()
        .toSound.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))
        .map((place) => {
          const canDownload = place.id === "local" && (place.models?.length ?? 0) > 0;
          return {
            key: place.id,
            title: goesUp(place, "to sound"),
            bold: place.id === now,
            note: [
              place.costs && place.ready ? "on the account of your key" : "",
              place.ready || !canDownload ? "" : "after a download",
            ]
              .filter(Boolean)
              .join(", "),
            disabled:
              place.ready || canDownload ? null : (place.reason ?? "It cannot be used yet."),
            run: () => {
              if (place.ready) take(place, null);
              else pickModel(app, environmentId, "to sound", (id) => take(place, id));
            },
          };
        }),
  });
}

export function readAloud(app: App, environmentId: EnvironmentId, markdown: string): void {
  stopReading(app);
  void whenKnown(app, environmentId, () => {
    const { aloud, speed, language, skipCode } = choices(app);
    const chosen = aloud[environmentId];
    const place = voiceOf(app, environmentId)
      .get()
      .toSound.find(({ id }) => id === chosen?.place);
    if (!chosen || place?.ready !== true) {
      if (place) app.say(place.reason ?? `${place.name} cannot be used now.`);
      pickReader(app, environmentId, () => readAloud(app, environmentId, markdown));
      return;
    }
    const now = play(
      app.client.speak(environmentId, {
        markdown,
        place: place.id,
        model: chosen.model,
        voice: chosen.voice,
        speed,
        language,
        skipCode,
      }),
    );
    playing.set(app, now);
    void app
      .busy(`Reading aloud, ${goesTo(place, "to sound")}   ^C stops`, now.over)
      .then((problem) => {
        if (playing.get(app) === now) playing.delete(app);
        if (problem !== null) app.fail(problem);
      });
  });
}
