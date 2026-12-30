/** Shows a diff that can be read again: the old files stay until the new ones are there. */
import type { Answer } from "../../ask.ts";
import { failure } from "../../errors.ts";
import { createSignal, keepRows } from "../../signal.ts";
import type { Diff, DiffFile, DiffSource, DiffState } from "./types.ts";

export interface Loaded {
  readonly files: ReadonlyArray<DiffFile>;
  readonly base: string | null;
  readonly truncated: boolean;
  readonly patch: (file: DiffFile) => ReturnType<Diff["patch"]>;
}

export function createDiff(
  source: DiffSource,
  load: () => Promise<Answer<Loaded>>,
  close = () => {},
): Diff {
  const state = createSignal<DiffState>({
    source,
    files: [],
    base: null,
    loading: true,
    truncated: false,
    problem: null,
  });
  let loaded: Loaded | null = null;
  let turn = 0;
  const read = async () => {
    turn += 1;
    const mine = turn;
    if (!state.get().loading) state.set({ ...state.get(), loading: true });
    const result = await load();
    if (mine !== turn) return;
    if (!result.ok) return state.set({ ...state.get(), loading: false, problem: result.message });
    loaded = result.value;
    const { files, base, truncated } = result.value;
    state.set({
      source,
      files: keepRows(state.get().files, files, (file) => file.id),
      base,
      loading: false,
      truncated,
      problem: null,
    });
  };
  void read();
  return {
    get: state.get,
    subscribe: state.subscribe,
    patch: async (fileId) => {
      const file = loaded?.files.find((candidate) => candidate.id === fileId);
      return loaded && file
        ? loaded.patch(file)
        : failure("This file is not in the diff any more.");
    },
    refresh: () => void read(),
    close: () => {
      turn += 1;
      close();
    },
  };
}
