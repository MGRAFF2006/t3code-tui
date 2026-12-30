/** Signs in to a server with tools, on the same page as an agent. T3 on the machine holds what comes of it. */
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { SignIn, SignInState } from "../../client/areas/providers/types.ts";
import type { Tools, ToolServer } from "../../client/areas/tools/types.ts";
import type { Result } from "../../client/types.ts";
import { createSignInPage } from "../providers/sign-in-page.ts";
import type { App } from "../types.ts";
import type { Place } from "./known.ts";

const no = async (): Promise<Result> => ({
  ok: false,
  message: "This sign-in does not need that.",
});
const ok = async (): Promise<Result> => ({ ok: true });

function accountOf(tools: Tools, { id }: ToolServer): SignIn {
  let state: SignInState = {
    loading: false,
    phase: "idle",
    message: null,
    methods: [{ id: "browser", name: "Browser", explanation: null, email: null }],
    step: null,
    install: { phase: "none", message: null, percent: null, note: null },
  };
  const listeners = new Set<() => void>();
  const set = (next: Partial<SignInState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: async () => {
      set({ phase: "starting", message: null, step: null });
      const answer = await tools.signIn(id);
      if (!answer.ok) {
        set({ phase: "failed", message: answer.message });
        return answer;
      }
      set({
        phase: "waiting",
        message: "The browser ends at a page that does not load. That is how it should be.",
        step: { kind: "browser", url: answer.url, paste: "address" },
      });
      return { ok: true };
    },
    paste: async (address) => {
      const { step, message } = state;
      set({ phase: "checking", message: "Checking", step: null });
      const answer = await tools.finishSignIn(id, address);
      // A wrong address is no reason to begin again.
      set(answer.ok ? { phase: "done", message: null } : { phase: "waiting", step, message });
      return answer;
    },
    opened: ok,
    cancel: ok,
    cancelInstall: ok,
    enter: no,
    type: no,
    resize: no,
    allow: no,
    signOut: no,
    install: no,
    close: () => listeners.clear(),
  };
}

export const signInServer = (app: App, { host }: Place, tools: Tools, server: ToolServer) =>
  app.push(
    createSignInPage(
      app,
      {
        host,
        info: {
          id: "tool-server" as ProviderInstanceId,
          name: server.name,
          program: server.name,
        },
      },
      "sign in",
      accountOf(tools, server),
    ),
  );
