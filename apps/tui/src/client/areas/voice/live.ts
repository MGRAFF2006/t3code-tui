/** Speech over T3's own calls. What is recorded or read goes to the place that was named with the call, and nowhere else. */
// oxlint-disable effecttsgo/global-fetch, effecttsgo/global-timers, effecttsgo/node-builtin-import -- the address of the sound is signed for one use, and a file of this client is read
import * as NodeFSP from "node:fs/promises";
import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import {
  createRuntimeCommand,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  cancelEnvironmentSpeechModelDownload,
  cancelSpeechSynthesisModelDownload,
  downloadEnvironmentSpeechModel,
  downloadSpeechSynthesisModel,
  getCloudSpeechKeys,
  getCloudSpeechModels,
  getEnvironmentSpeechModels,
  getEnvironmentSpeechStatus,
  getSpeechSynthesisModels,
  installEnvironmentSpeechModel,
  isSpeechModelBusyError,
  removeEnvironmentSpeechModel,
  removeSpeechSynthesisModel,
  requireCloudSpeechKey,
  selectEnvironmentSpeechModel,
  setCloudSpeechKey,
  speakSpeechMath,
  speechModelDownloadErrorDetail,
  startSpeechSynthesis,
  transcribeCloudPcm,
  transcribeEnvironmentPcm,
} from "@t3tools/client-runtime/voice-input";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  type AuthEnvironmentScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SpeechSynthesisProvider } from "@t3tools/contracts/readAloud";
import {
  speechSpeedAppliedByProvider,
  SPEECH_SYNTHESIS_MAX_TEXT,
} from "@t3tools/contracts/readAloud";
import { SecretProviderId } from "@t3tools/contracts/secretReference";
import {
  DEFAULT_OPENROUTER_TRANSCRIPTION_MODEL,
  DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS,
  type SpeechCustomWords,
} from "@t3tools/contracts/speech";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { readAloudSpeech, splitReadAloudText } from "@t3tools/shared/read-aloud";
import { resolveSpeechVocabulary } from "@t3tools/shared/speech";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { Asker } from "../../ask.ts";
import { done, errorSentence, failure, notConnected, onlyRead } from "../../errors.ts";
import { grantedOn } from "../../granted.ts";
import { createWrites } from "../../ordered-writes.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Failure, Result } from "../../types.ts";
import {
  SPEAKING_START,
  type SpeakingState,
  TRANSCRIPTION_START,
  type TranscriptionState,
  VOICE_START,
  type VoiceArea,
  type VoiceState,
} from "./types.ts";
import { type Asked, placesOf } from "./view.ts";
import { samplesOf } from "./wav.ts";

/** A failure can hold a key, or what was said. */
const QUIET = { reportFailure: false, reportDefect: false } as const;
const LOOK_AGAIN_MS = 1_500;
const NOTHING: Asked = { status: null, models: null, keys: null, cloudModels: null, catalogs: {} };
const STOPPED = "It was stopped.";
const NO_ANSWER = "T3 could not say what it can do with speech.";

type Answer<A> = { readonly ok: true; readonly value: A } | Failure;
class VoiceFailed extends Schema.TaggedError<VoiceFailed>()("VoiceFailed", {
  cause: Schema.Defect(),
}) {}
const isFailed = Schema.is(VoiceFailed);

/** What a call of T3 needs is only known to its own runtime. */
type Needs = Effect.Services<ReturnType<typeof getCloudSpeechKeys>>;

const reasonOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null && "reason" in error ? error.reason : null;
/** T3 names a page of its own apps, which is not here. */
const withoutPage = (message: string) => message.replace(/ in Settings → Voice/gu, "");

function sentenceOf(error: unknown, host: string, fallback: string): string {
  const inner =
    typeof error === "object" && error !== null && "cause" in error && error.cause
      ? error.cause
      : error;
  for (const one of [error, inner]) {
    if (isSpeechModelBusyError(one)) return `${host} is busy with speech. Try again in a moment.`;
    const detail = speechModelDownloadErrorDetail(one);
    if (detail !== undefined) return detail;
    const reason = reasonOf(one);
    if (reason === "speech_unavailable") return `T3 on ${host} cannot do this.`;
    if (reason === "invalid_audio") return `T3 on ${host} could not read the recording.`;
    const tag = typeof one === "object" && one !== null && "_tag" in one ? one._tag : "";
    if (
      one instanceof Error &&
      ["VoiceTranscriptionError", "CloudSpeechError", "SpeechSynthesisError"].includes(String(tag))
    )
      return withoutPage(one.message);
  }
  return errorSentence(error, host, fallback);
}

export function createVoice(services: Asker): VoiceArea {
  const { atoms, registry, hostLabel } = services;
  /** What came of it goes round the command, which would lose its type. */
  const command = createRuntimeCommand(atoms.runtime, {
    label: "tui:voice",
    execute: (effect: Effect.Effect<void, VoiceFailed, Needs>) => effect,
  });
  const configOf = (environmentId: EnvironmentId) =>
    registry.get(atoms.server.configValueAtom(environmentId));

  /** One question to the machine over its own connection. */
  async function call<A, E>(
    environmentId: EnvironmentId,
    make: (prepared: PreparedConnection) => Effect.Effect<A, E, Needs>,
    fallback: string,
    signal?: AbortSignal,
  ): Promise<Answer<A>> {
    const host = hostLabel(environmentId);
    const prepared = Option.getOrNull(
      registry.get(atoms.session.preparedConnectionValueAtom(environmentId)),
    );
    if (
      prepared === null ||
      registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected"
    )
      return failure(notConnected(host));
    let value: Option.Option<A> = Option.none();
    const result = await runAtomCommand(
      registry,
      command,
      make(prepared).pipe(
        Effect.map((answer) => {
          value = Option.some(answer);
        }),
        Effect.mapError((cause) => new VoiceFailed({ cause })),
      ),
      { ...QUIET, ...(signal && { signal }) },
    );
    if (result._tag === "Success" && Option.isSome(value)) return { ok: true, value: value.value };
    if (signal?.aborted) return failure(STOPPED);
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result))
      return failure(notConnected(host));
    const error = squashAtomCommandFailure(result);
    return failure(sentenceOf(isFailed(error) ? error.cause : error, host, fallback));
  }

  return {
    voice: (environmentId) => {
      const configAtom = atoms.server.configValueAtom(environmentId);
      const sessionAtom = atoms.session.sessionStateAtom(environmentId);
      const phaseAtom = atoms.presentations.connectionPhaseAtom(environmentId);
      const state = createSignal<VoiceState>(VOICE_START);
      let asked = NOTHING;
      let loading = true;
      let problem: string | null = null;
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const granted = () => grantedOn(atoms, (atom) => registry.get(atom), environmentId);
      const may = (scope: AuthEnvironmentScope) => granted().may(scope);
      const show = () => {
        if (closed) return;
        const config = registry.get(configAtom);
        const host = hostLabel(environmentId);
        const { known: knowsRights } = granted();
        const before = state.get();
        const places =
          config === null || loading
            ? { toText: before.toText, toSound: before.toSound }
            : placesOf(host, asked, config.settings.cloudSpeechCredentials);
        const next: VoiceState = {
          loading: loading || config === null || !knowsRights,
          problem,
          refused: knowsRights && !may(AuthOrchestrationOperateScope) ? onlyRead(host) : null,
          locked: knowsRights && !may(AuthSettingsWriteScope) ? onlyRead(host) : null,
          ...places,
          words: config?.settings.speechProjectCustomWords ?? [],
        };
        queueMicrotask(() => {
          if (!closed)
            state.set(
              keep(state.get(), {
                ...next,
                toText: keepRows(state.get().toText, next.toText, ({ id }) => id),
                toSound: keepRows(state.get().toSound, next.toSound, ({ id }) => id),
              }),
            );
        });
      };
      const ask = <A, E>(
        make: (prepared: PreparedConnection) => Effect.Effect<A, E, Needs>,
      ): Promise<Answer<A>> => call(environmentId, make, NO_ANSWER);
      const valueOf = <A>(answer: Answer<A> | null) => (answer?.ok ? answer.value : null);
      const isBusy = () =>
        [
          ...(asked.models?.models.map((model) => model.state) ?? []),
          ...(asked.catalogs.local?.models.map(({ install }) => install?.state) ?? []),
        ].some((one) => one === "downloading" || one === "verifying");

      let looks = 0;
      /** Only the machine itself is asked. */
      const load = async () => {
        const mine = (looks += 1);
        const capabilities = registry.get(configAtom)?.environment.capabilities;
        const local = capabilities?.voiceTranscription === true;
        const cloud = capabilities?.cloudVoiceTranscription === true;
        const [status, models, keys, sound] = await Promise.all([
          local ? ask(getEnvironmentSpeechStatus) : null,
          local ? ask((prepared) => getEnvironmentSpeechModels(prepared)) : null,
          cloud ? ask(getCloudSpeechKeys) : null,
          local || cloud ? ask((prepared) => getSpeechSynthesisModels(prepared, "local")) : null,
        ]);
        // A later one knows more, also when it was faster.
        if (closed || mine !== looks) return;
        const { local: _old, ...others } = asked.catalogs;
        const catalog = valueOf(sound);
        asked = {
          ...asked,
          status: valueOf(status),
          models: valueOf(models),
          keys: valueOf(keys),
          catalogs: { ...others, ...(catalog && { local: catalog }) },
        };
        const failed = [status, keys].find((answer) => answer?.ok === false);
        problem = failed?.ok === false ? failed.message : null;
        loading = false;
        show();
        // Another client can have begun a download too.
        if (isBusy()) soon();
      };
      const soon = () => {
        timer ??= setTimeout(() => {
          timer = null;
          void load();
        }, LOOK_AGAIN_MS);
      };
      const begin = () => {
        if (registry.get(phaseAtom) === "connected" && registry.get(configAtom) !== null)
          void load();
        else show();
      };
      const stops = [
        registry.subscribe(configAtom, () => (loading ? begin() : show())),
        registry.subscribe(sessionAtom, show),
        registry.subscribe(phaseAtom, begin),
      ];
      begin();

      const { inOrder, write } = createWrites(
        services,
        environmentId,
        "The words could not be saved.",
      );
      const change = async <A, E>(
        make: (prepared: PreparedConnection) => Effect.Effect<A, E, Needs>,
        fallback: string,
      ): Promise<Result> => {
        const { locked } = state.get();
        if (locked !== null) return failure(locked);
        const answer = await call(environmentId, make, fallback);
        await load();
        return answer.ok ? done : answer;
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        look: async (direction, place) => {
          if (place === "local") return done;
          if (direction === "to text") {
            if (place !== "openrouter") return done;
            const answer = await call(
              environmentId,
              getCloudSpeechModels,
              "OpenRouter did not answer with its models.",
            );
            if (!answer.ok) return answer;
            asked = { ...asked, cloudModels: answer.value };
          } else {
            const answer = await call(
              environmentId,
              (prepared) => getSpeechSynthesisModels(prepared, place as SpeechSynthesisProvider),
              "The service did not answer with its voices.",
            );
            if (!answer.ok) return answer;
            asked = { ...asked, catalogs: { ...asked.catalogs, [place]: answer.value } };
          }
          show();
          return done;
        },
        setModel: (id) =>
          change(
            (prepared) => selectEnvironmentSpeechModel(prepared, id),
            "The model could not be chosen.",
          ),
        download: (direction, id) => {
          // Its progress is only seen by asking again.
          soon();
          const fallback = "The model could not be downloaded.";
          if (direction === "to sound")
            return change((prepared) => downloadSpeechSynthesisModel(prepared, id), fallback);
          const isFirst =
            asked.status?.supported === true && asked.status.state === "missing-model";
          return isFirst
            ? change((prepared) => installEnvironmentSpeechModel(prepared, id), fallback)
            : change((prepared) => downloadEnvironmentSpeechModel(prepared, id), fallback);
        },
        cancelDownload: (direction, id) =>
          direction === "to text"
            ? change(
                (prepared) => cancelEnvironmentSpeechModelDownload(prepared, id),
                "The download could not be stopped.",
              )
            : change(
                (prepared) => cancelSpeechSynthesisModelDownload(prepared, id),
                "The download could not be stopped.",
              ),
        removeModel: (direction, id) =>
          direction === "to text"
            ? change(
                (prepared) => removeEnvironmentSpeechModel(prepared, id),
                "The model could not be removed.",
              )
            : change(
                (prepared) => removeSpeechSynthesisModel(prepared, id),
                "The model could not be removed.",
              ),
        setKey: async (place, key) => {
          if (place === "local") return failure("A model of the machine itself needs no key.");
          if (key && "value" in key && key.value.trim() === "")
            return failure("Something has to stand here.");
          const value =
            key === null
              ? null
              : "value" in key
                ? key.value.trim()
                : { provider: SecretProviderId.make(key.source), reference: key.reference };
          return change(
            (prepared) => setCloudSpeechKey(prepared, place, value),
            "The key could not be saved.",
          );
        },
        setWords: (words) =>
          inOrder(
            () => state.get().locked,
            () => {
              const next = words.map(({ term, aliases }) => ({
                term: term.trim(),
                aliases: aliases.map((alias) => alias.trim()).filter(Boolean),
              }));
              const why = wordsProblem(next);
              if (why !== null) return Promise.resolve(failure(why));
              return write({ speechProjectCustomWords: next }, ({ settings }) =>
                Equal.equals(settings.speechProjectCustomWords, next),
              );
            },
          ),
        refresh: () => void load(),
        close: () => {
          closed = true;
          if (timer !== null) clearTimeout(timer);
          for (const stop of stops) stop();
        },
      };
    },

    transcribe: (environmentId, request) => {
      const state = createSignal<TranscriptionState>(TRANSCRIPTION_START);
      const ending = new AbortController();
      const finish = (next: Partial<TranscriptionState>) =>
        queueMicrotask(() => {
          if (state.get().state === "running") state.set({ ...state.get(), ...next });
        });
      const cancel = () => {
        ending.abort();
        finish({ state: "cancelled" });
      };
      const run = async (): Promise<Answer<{ readonly text: string }>> => {
        const { path, place, model, language, words, projectId } = request;
        if (path === "")
          return failure(
            "This client stopped while the recording was turned into text. Try it again.",
          );
        const file = await NodeFSP.readFile(path).catch(() => null);
        if (file === null) return failure("The recording is not there any more.");
        const samples = samplesOf(file);
        if (!samples.ok) return samples;
        const config = configOf(environmentId);
        const project = projectId
          ? registry.get(atoms.projects.projectAtom({ environmentId, projectId }))
          : null;
        const settings = config
          ? projectId
            ? resolveProjectSettings(config.settings, projectId, project ?? undefined).settings
            : config.settings
          : null;
        const options = {
          ...DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS,
          speechLanguage: language,
          ...resolveSpeechVocabulary({
            personal: words,
            project: settings?.speechProjectCustomWords ?? [],
            hints: project ? [project.title] : [],
          }),
        };
        const canSend = () => !ending.signal.aborted;
        const { s16le } = samples;
        const fallback = "The recording could not be turned into text.";
        if (place === "local")
          return call(
            environmentId,
            (prepared) => transcribeEnvironmentPcm(prepared, { s16le }, options, canSend),
            fallback,
            ending.signal,
          );
        const key = await call(
          environmentId,
          (prepared) => requireCloudSpeechKey(prepared, place),
          fallback,
          ending.signal,
        );
        if (!key.ok) return key;
        return call(
          environmentId,
          (prepared) =>
            transcribeCloudPcm(
              prepared,
              place,
              { s16le },
              options,
              canSend,
              place === "openrouter"
                ? (model ?? DEFAULT_OPENROUTER_TRANSCRIPTION_MODEL)
                : undefined,
            ),
          fallback,
          ending.signal,
        );
      };
      void run().then(
        (answer) =>
          finish(
            answer.ok
              ? { state: "done", text: answer.value.text.trim() }
              : { state: "failed", problem: answer.message },
          ),
        () => finish({ state: "failed", problem: "The recording could not be turned into text." }),
      );
      return { get: state.get, subscribe: state.subscribe, cancel, close: cancel };
    },

    speak: (environmentId, request) => {
      const { markdown, place, voice, speed, language, skipCode } = request;
      const state = createSignal<SpeakingState>(SPEAKING_START);
      const ending = new AbortController();
      const { signal } = ending;
      const set = (next: Partial<SpeakingState>) =>
        queueMicrotask(() => state.set({ ...state.get(), ...next }));
      const lost = "The answer could not be read aloud.";
      const provider = place as SpeechSynthesisProvider;

      /** Formulas as words, by the rules of the machine. The first look only finds them. */
      const wordsFor = async () => {
        const found = new Set<string>();
        readAloudSpeech(markdown, skipCode, {
          math: (tex) => {
            found.add(tex);
            return undefined;
          },
        });
        const formulas = [...found].slice(0, 1_000).map((tex) => ({ tex, display: false }));
        if (formulas.length === 0) return {};
        const answer = await call(
          environmentId,
          (prepared) => speakSpeechMath(prepared, formulas, language === "auto" ? "en" : language),
          lost,
          signal,
        );
        if (!answer.ok) return {};
        const spoken = new Map(formulas.map(({ tex }, index) => [tex, answer.value.words[index]]));
        return { math: (tex: string) => spoken.get(tex) ?? undefined };
      };
      const prepare = async () => {
        if (markdown === "")
          return failure("This client stopped while it read aloud. Begin again.");
        if (place === "openai") return failure("OpenAI turns speech into text only.");
        const catalog = await call(
          environmentId,
          (prepared) => getSpeechSynthesisModels(prepared, provider),
          lost,
          signal,
        );
        if (!catalog.ok) return catalog;
        if (catalog.value.error !== undefined) return failure(withoutPage(catalog.value.error));
        const model = request.model || catalog.value.defaultModel;
        const parts = splitReadAloudText(
          readAloudSpeech(markdown, skipCode, await wordsFor()).text,
          SPEECH_SYNTHESIS_MAX_TEXT,
        );
        if (parts.length === 0) return failure("There is nothing to read aloud in this answer.");
        const rate = speechSpeedAppliedByProvider(catalog.value, model) ? 1 : speed;
        return { ok: true, model, parts, rate } as const;
      };
      const start = async (text: string, model: string) => {
        const started = await call(
          environmentId,
          (prepared) =>
            startSpeechSynthesis(prepared, provider, {
              text,
              model,
              voice: voice ?? "",
              speed,
              language,
            }),
          lost,
          signal,
        );
        if (!started.ok) return started;
        const response = await globalThis.fetch(started.value.url, { redirect: "error", signal });
        if (response.ok && response.body)
          return { ok: true, reader: response.body.getReader() } as const;
        await response.body?.cancel();
        return failure(lost);
      };

      const ready = prepare();
      /** The first part is begun before anybody asks, so that it is there sooner. */
      let part = 0;
      const open = async () => {
        const known = await ready;
        if (!known.ok) return known;
        const text = known.parts[part];
        part += 1;
        return text === undefined ? null : start(text, known.model);
      };
      let current = open();
      let isOver = false;
      const fail = (message: string): Failure => {
        isOver = true;
        set({ state: "failed", problem: message });
        return failure(message);
      };
      void Promise.all([ready, current]).then(
        ([known, first]) => {
          if (!known.ok) fail(known.message);
          else if (first !== null && !first.ok) fail(first.message);
          else set({ state: "speaking", rate: known.rate });
        },
        () => {
          if (!signal.aborted) fail(lost);
        },
      );
      const next = async (): Promise<
        Awaited<ReturnType<ReturnType<VoiceArea["speak"]>["next"]>>
      > => {
        if (isOver && state.get().problem === null) return { ok: true, bytes: null };
        const now = await current;
        if (now === null) {
          isOver = true;
          set({ state: "done" });
          return { ok: true, bytes: null };
        }
        if (!now.ok) return fail(now.message);
        const piece = await now.reader.read();
        if (!piece.done) return { ok: true, bytes: piece.value };
        current = open();
        return next();
      };
      // One after the other, also when somebody asks twice.
      let last: Promise<unknown> = Promise.resolve();
      return {
        get: state.get,
        subscribe: state.subscribe,
        next: () => {
          const answer = last
            .then(next)
            .catch(() => (signal.aborted ? failure(STOPPED) : fail(lost)));
          last = answer;
          return answer;
        },
        close: () => ending.abort(),
      };
    },
  };
}

/** T3 refuses the whole list otherwise, without saying which word it was. */
function wordsProblem(words: SpeechCustomWords): string | null {
  if (words.length > 100) return "T3 keeps at most 100 words.";
  const seen = new Set<string>();
  for (const { term, aliases } of words) {
    if (aliases.length > 8) return `${term} has more than 8 other ways to be heard.`;
    for (const each of [term, ...aliases]) {
      if (each === "") return "A word cannot be empty.";
      if (each.length > 50) return `${each.slice(0, 20)}… is longer than 50 letters.`;
      const key = each.normalize("NFC").toLocaleLowerCase();
      if (seen.has(key)) return `${each} is there twice.`;
      seen.add(key);
    }
  }
  return null;
}
