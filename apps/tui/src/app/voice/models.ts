/** The models a machine can work out speech with itself. There are dozens, from small to several gigabytes. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { VoiceDirection, VoiceModel } from "../../client/areas/voice/types.ts";
import { sizeOf } from "../files/kinds.ts";
import { refused } from "../rights.ts";
import type { App } from "../types.ts";
import { voiceOf } from "./kept.ts";

const MANY = 4;

const about = ({ name, size, languages, recommended, explanation }: VoiceModel): string =>
  [
    size === null ? "" : sizeOf(size),
    languages.length === 0
      ? ""
      : languages.length > MANY
        ? `${languages.length} languages`
        : languages.join(", "),
    recommended ? "recommended" : "",
    // T3 fills it with the name where it knows nothing else.
    explanation?.startsWith(name) === true ? "" : (explanation ?? ""),
  ]
    .filter(Boolean)
    .join(", ");

const listOf = (app: App, environmentId: EnvironmentId, direction: VoiceDirection) => {
  const { toText, toSound } = voiceOf(app, environmentId).get();
  const place = (direction === "to text" ? toText : toSound).find(({ id }) => id === "local");
  return { place, models: place?.models ?? [] };
};

/** `then` runs once the chosen one is there. */
export function pickModel(
  app: App,
  environmentId: EnvironmentId,
  direction: VoiceDirection,
  then: (id: string) => void,
): void {
  if (refused(app, environmentId, "settings:write")) return;
  const voice = voiceOf(app, environmentId);
  const { place } = listOf(app, environmentId, direction);
  if (!place) return;
  const locked = voice.get().locked;
  app.open({
    kind: "pick",
    long: true,
    title: `Models of ${place.goes.host} ${direction}`,
    placeholder: "A name, a language such as de, or recommended",
    enter: "take it",
    rows: (query) => {
      const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
      const { models } = listOf(app, environmentId, direction);
      const fits = ({ name, languages, recommended }: VoiceModel) => {
        const text =
          `${name} ${languages.join(" ")} ${recommended ? "recommended" : ""}`.toLowerCase();
        return words.every((word) =>
          word.length === 2 ? languages.includes(word) || text.includes(word) : text.includes(word),
        );
      };
      const first = ({ state, recommended }: VoiceModel) =>
        state === "there" ? 0 : state === "downloading" ? 1 : recommended ? 2 : 3;
      return models
        .filter(fits)
        .toSorted((one, other) => first(one) - first(other))
        .map((model) => ({
          key: model.id,
          title: model.name,
          note: about(model),
          bold: model.id === place.model,
          right:
            model.state === "there"
              ? "there"
              : model.state === "downloading"
                ? `${model.percent ?? 0} %`
                : model.state === "checking"
                  ? "is checked"
                  : "",
          disabled: model.state === "there" ? null : locked,
          enter: model.state === "there" ? "take it" : "download it",
          run: () => {
            if (model.state === "there") then(model.id);
            else void download(app, environmentId, direction, model, then);
          },
        }));
    },
  });
}

async function download(
  app: App,
  environmentId: EnvironmentId,
  direction: VoiceDirection,
  { id, name }: VoiceModel,
  then: (id: string) => void,
): Promise<void> {
  const find = () => listOf(app, environmentId, direction).models.find((each) => each.id === id);
  const done = await app.busy(
    () => `Downloading ${name}  ${find()?.percent ?? 0} %`,
    voiceOf(app, environmentId).download(direction, id),
  );
  if (!done.ok) app.fail(done.message);
  else if (find()?.state === "there") then(id);
}
