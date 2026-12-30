/**
 * Speech on a machine: a recording to text, and an answer to sound. Where it is worked out is chosen for each call and never
 * changed on the way: a machine that cannot do it does not hand it on to a service in the cloud, or to another machine.
 *
 * T3 keeps with each client, so this client keeps it itself: the place, the language, one's own words, voice and speed.
 * T3 keeps with the machine: its local model, the keys, and the words everybody there shares.
 */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal } from "../../types.ts";
import type { KeptSecret, NewSecret } from "../agent-settings/types.ts";

export type VoiceDirection = "to text" | "to sound";
/** `local` is worked out on the machine itself. The others are services in the cloud, which the machine asks with its key. */
export type VoicePlaceId = "local" | "openai" | "xai" | "openrouter" | "elevenlabs";

export interface VoiceModel {
  readonly id: string;
  readonly name: string;
  readonly explanation: string | null;
  /** Of one that runs on the machine: whether it is there. A service has all of its own. */
  readonly state: "there" | "to download" | "downloading" | "checking";
  /** In bytes, with what else has to be downloaded for it. */
  readonly size: number | null;
  /** Only while `downloading`. */
  readonly percent: number | null;
  /** Short codes, such as `de`. Empty when nobody says. */
  readonly languages: ReadonlyArray<string>;
  readonly recommended: boolean;
  /** Only of a model that speaks, and only where one can be chosen. */
  readonly voices: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

export interface VoicePlace {
  readonly id: VoicePlaceId;
  /** "On homelab-dev", "OpenAI" */
  readonly name: string;
  /** Where what is said or read goes. The machine comes first in any case; `provider` null: it stays there. */
  readonly goes: { readonly host: string; readonly provider: string | null };
  readonly ready: boolean;
  /** Why not, in one sentence with what to do. null when ready. */
  readonly reason: string | null;
  /** Of a service. null for the machine itself. */
  readonly key: KeptSecret | null;
  /** The service counts what is sent against the account of the key. */
  readonly costs: boolean;
  /** To begin with. For `local` "to text" the model the machine uses for everybody; `setModel` changes it. */
  readonly model: string | null;
  /** Of a service they are only asked for with `look`. null: nobody asked yet. */
  readonly models: ReadonlyArray<VoiceModel> | null;
  /** That can be named beforehand. Empty: only found out by itself. */
  readonly languages: ReadonlyArray<string>;
  /** Finds out by itself what is spoken. */
  readonly detects: boolean;
}

/** A word that is to be written like this, and what is heard instead of it. */
export interface VoiceWord {
  readonly term: string;
  readonly aliases: ReadonlyArray<string>;
}

export interface VoiceState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** Why this client can use none of it there, such as access that only reads. */
  readonly refused: string | null;
  /** Why models, keys and words cannot be changed there. */
  readonly locked: string | null;
  readonly toText: ReadonlyArray<VoicePlace>;
  readonly toSound: ReadonlyArray<VoicePlace>;
  /** For everybody who dictates on this machine. `transcribe` takes them along, and those of the project. */
  readonly words: ReadonlyArray<VoiceWord>;
}

export interface Voice extends Signal<VoiceState> {
  /** Asks a service for its models and voices. Nothing of a person goes there by that. */
  look(direction: VoiceDirection, place: VoicePlaceId): Promise<Result>;
  /** The local model everybody on the machine dictates with. It has to be there. */
  setModel(id: string): Promise<Result>;
  /** Answers when it is there, or was cancelled. `percent` goes along. The first one to text is taken into use at once. */
  download(direction: VoiceDirection, id: string): Promise<Result>;
  cancelDownload(direction: VoiceDirection, id: string): Promise<Result>;
  removeModel(direction: VoiceDirection, id: string): Promise<Result>;
  /** The same key is used in both directions. null takes it away. */
  setKey(place: VoicePlaceId, key: NewSecret | null): Promise<Result>;
  setWords(words: ReadonlyArray<VoiceWord>): Promise<Result>;
  refresh(): void;
  close(): void;
}

export interface TranscribeRequest {
  /** WAV, 16 kHz, one channel, 16 bit. It is only read. */
  readonly path: string;
  /** As it was shown. Nothing goes anywhere else. */
  readonly place: VoicePlaceId;
  /** Of a service with several models. For `local` the one of the machine counts. */
  readonly model?: string | null;
  /** `auto` or a code of `languages`. */
  readonly language: string;
  /** One's own. */
  readonly words: ReadonlyArray<VoiceWord>;
  /** Brings its own words and its name, which is then understood better. */
  readonly projectId?: ProjectId;
}

export interface TranscriptionState {
  readonly state: "running" | "done" | "failed" | "cancelled";
  /** After `done`. Empty: nothing was said. */
  readonly text: string | null;
  readonly problem: string | null;
}
export interface Transcription extends Signal<TranscriptionState> {
  /** Nothing is sent any more. What a service has already got it has. */
  cancel(): void;
  /** Cancels as well, while it runs. */
  close(): void;
}

export interface SpeakRequest {
  /** One answer. T3's own rules say what is read of code, tables and links. */
  readonly markdown: string;
  readonly place: VoicePlaceId;
  /** null: the one the place begins with. */
  readonly model: string | null;
  readonly voice: string | null;
  /** From 0.7 to 1.5. */
  readonly speed: number;
  readonly language: string;
  readonly skipCode: boolean;
}

export interface SpeakingState {
  readonly state: "preparing" | "speaking" | "done" | "failed";
  /** How fast the player has to play it: 1 where the service made it faster already. null while `preparing`. */
  readonly rate: number | null;
  readonly problem: string | null;
}
export interface Speaking extends Signal<SpeakingState> {
  /** The next piece of one MP3 stream, or null at its end. Ask for one after the other. */
  next(): Promise<{ readonly ok: true; readonly bytes: Uint8Array | null } | Failure>;
  /** At once. The machine stops working on it. */
  close(): void;
}

export interface VoiceArea {
  voice(environmentId: EnvironmentId): Voice;
  transcribe(environmentId: EnvironmentId, request: TranscribeRequest): Transcription;
  speak(environmentId: EnvironmentId, request: SpeakRequest): Speaking;
}

export const VOICE_START: VoiceState = {
  loading: true,
  problem: null,
  refused: null,
  locked: null,
  toText: [],
  toSound: [],
  words: [],
};
export const TRANSCRIPTION_START: TranscriptionState = {
  state: "running",
  text: null,
  problem: null,
};
export const SPEAKING_START: SpeakingState = { state: "preparing", rate: null, problem: null };
