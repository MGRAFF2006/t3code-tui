/** A sign-in on the other side: what is shown until it answers, and what can be asked of it. */
import type { SignIn, SignInState } from "./areas/providers/types.ts";
import { forward } from "./worker/forward.ts";

export const SIGN_IN_START: SignInState = {
  loading: true,
  phase: "idle",
  message: null,
  methods: [],
  step: null,
  install: { phase: "none", message: null, percent: null, note: null },
};

export const signInBox = (watch: Parameters<typeof forward<SignInState, SignIn>>[0]): SignIn =>
  forward<SignInState, SignIn>(watch, [
    "start",
    "opened",
    "paste",
    "enter",
    "type",
    "resize",
    "allow",
    "cancel",
    "signOut",
    "install",
    "cancelInstall",
  ]);
