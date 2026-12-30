/** What a machine and its services can do with speech, as rows. Pure. */
import {
  CLOUD_SPEECH_PROVIDER_NAMES,
  type CloudSpeechKeys,
  type CloudSpeechModels,
  CloudSpeechProvider,
  DEFAULT_OPENROUTER_TRANSCRIPTION_MODEL,
  type EnvironmentSpeechModels,
  type EnvironmentSpeechStatus,
} from "@t3tools/contracts/speech";
import {
  CloudSpeechSynthesisProvider,
  type SpeechSynthesisCatalog,
} from "@t3tools/contracts/readAloud";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { cloudSpeechLanguages, speechModelDownloadPercent } from "@t3tools/shared/speech";
import { keptOf } from "../agent-settings/view.ts";
import type { VoiceModel, VoicePlace } from "./types.ts";

/** What was asked of a machine. null: not yet, or it did not answer. */
export interface Asked {
  readonly status: EnvironmentSpeechStatus | null;
  readonly models: EnvironmentSpeechModels | null;
  readonly keys: CloudSpeechKeys | null;
  /** Of OpenRouter, the only service with a choice to text. */
  readonly cloudModels: CloudSpeechModels | null;
  readonly catalogs: Readonly<Partial<Record<string, SpeechSynthesisCatalog>>>;
}

const STATES = {
  installed: "there",
  downloadable: "to download",
  downloading: "downloading",
  verifying: "checking",
} as const;
const percentOf = (state: keyof typeof STATES, size: number, downloaded = 0) =>
  state === "downloading" && size > 0 ? speechModelDownloadPercent(downloaded, size) : null;

const plain = (id: string, name: string): VoiceModel => ({
  id,
  name,
  explanation: null,
  state: "there",
  size: null,
  percent: null,
  languages: [],
  recommended: false,
  voices: [],
});

const spoken = ({ models }: SpeechSynthesisCatalog): ReadonlyArray<VoiceModel> =>
  models.map(({ id, name, description, voices, voiceNames, languages, recommended, install }) => ({
    ...plain(id, name),
    explanation: description ?? null,
    state: install ? STATES[install.state] : "there",
    size: install?.size ?? null,
    percent: install ? percentOf(install.state, install.size, install.downloaded) : null,
    languages: languages ?? [],
    recommended: recommended === true,
    voices: voices.map((voice) => ({ id: voice, name: voiceNames?.[voice] ?? voice })),
  }));

function localToText(host: string, { status, models }: Asked): VoicePlace {
  const supported = status?.supported === true ? status : null;
  const missing = supported?.state === "missing-model";
  return {
    id: "local",
    name: `On ${host}`,
    goes: { host, provider: null },
    ready: supported !== null && !missing,
    reason:
      status === null
        ? `T3 on ${host} is too old to turn speech into text.`
        : !status.supported
          ? status.reason
          : missing
            ? "Its model has to be downloaded first."
            : null,
    key: null,
    costs: false,
    model: supported?.modelId ?? null,
    models:
      models?.models.map((model) => ({
        ...plain(model.id, model.name),
        explanation: model.description,
        state: STATES[model.state],
        size: model.size,
        percent: percentOf(model.state, model.size, model.downloaded),
        languages: model.languages,
        recommended: model.recommended,
      })) ?? [],
    languages: supported?.languages ?? [],
    detects: supported?.supportsLanguageDetection !== false,
  };
}

function localToSound(host: string, { catalogs }: Asked): VoicePlace {
  const catalog = catalogs.local;
  const models = catalog ? spoken(catalog) : [];
  const first = models.find(({ id }) => id === catalog?.defaultModel);
  const isThere = models.some(({ state }) => state === "there");
  return {
    id: "local",
    name: `On ${host}`,
    goes: { host, provider: null },
    ready: catalog !== undefined && catalog.error === undefined && isThere,
    reason:
      catalog === undefined
        ? `T3 on ${host} cannot read aloud itself.`
        : (catalog.error ?? (isThere ? null : "Its model has to be downloaded first.")),
    key: null,
    costs: false,
    model:
      (first?.state === "there" ? first : models.find(({ state }) => state === "there"))?.id ??
      null,
    models,
    languages: [...new Set(models.flatMap(({ languages }) => languages))],
    detects: true,
  };
}

export function placesOf(
  host: string,
  asked: Asked,
  credentials: ServerSettings["cloudSpeechCredentials"],
): { readonly toText: ReadonlyArray<VoicePlace>; readonly toSound: ReadonlyArray<VoicePlace> } {
  const service = (
    id: CloudSpeechProvider,
    more: Pick<VoicePlace, "model" | "models">,
  ): VoicePlace => {
    const name = CLOUD_SPEECH_PROVIDER_NAMES[id];
    const hasKey = asked.keys?.[id] === true;
    return {
      id,
      name,
      goes: { host, provider: name },
      ready: hasKey,
      reason: hasKey ? null : `${host} has no key for ${name} yet.`,
      key: keptOf(credentials[id], hasKey),
      costs: true,
      ...cloudSpeechLanguages,
      detects: cloudSpeechLanguages.supportsLanguageDetection,
      ...more,
    };
  };
  // An old T3 names only the services that it knows.
  const known = (id: CloudSpeechProvider) => asked.keys !== null && asked.keys[id] !== undefined;
  return {
    toText: [
      localToText(host, asked),
      ...CloudSpeechProvider.literals.filter(known).map((id) =>
        service(
          id,
          id === "openrouter"
            ? {
                model: DEFAULT_OPENROUTER_TRANSCRIPTION_MODEL,
                models: asked.cloudModels?.models.map((one) => plain(one.id, one.name)) ?? null,
              }
            : { model: null, models: [] },
        ),
      ),
    ],
    toSound: [
      localToSound(host, asked),
      ...CloudSpeechSynthesisProvider.literals.filter(known).map((id) => {
        const catalog = asked.catalogs[id];
        const place = service(id, {
          model: catalog?.defaultModel || null,
          models: catalog ? spoken(catalog) : null,
        });
        return catalog?.error === undefined || !place.ready
          ? place
          : { ...place, ready: false, reason: catalog.error };
      }),
    ],
  };
}
