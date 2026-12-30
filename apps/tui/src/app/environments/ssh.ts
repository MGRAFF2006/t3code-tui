/** What `ssh` asks while a machine is connected through it. */
import type { App } from "../types.ts";

/** `ssh` can ask at any time, also when a saved machine connects again. Nothing somebody is in the middle of is covered. */
export function answerSshQuestions(app: App): () => void {
  const { sshQuestions, answerSsh } = app.client;
  let shown: string | null = null;
  const look = () => {
    const question = sshQuestions.get().questions[0];
    if (!question || question.id === shown || !app.isFree()) return;
    shown = question.id;
    let answered = false;
    app.open({
      kind: "ask",
      title: `SSH to ${question.destination}`,
      about:
        question.attempt > 1
          ? "That was not right. Try again."
          : "SSH asks, and T3 does not keep it.",
      placeholder: question.prompt,
      secret: true,
      enter: "sign in",
      run: (text) => {
        answered = true;
        answerSsh(question.id, text);
        return null;
      },
      closed: () => {
        if (!answered) queueMicrotask(() => !answered && answerSsh(question.id, null));
        queueMicrotask(() => app.anyway(look));
      },
    });
  };
  const ask = () => app.anyway(look);
  const stops = [sshQuestions.subscribe(ask), app.whenFree(ask)];
  ask();
  return () => {
    for (const stop of stops) stop();
  };
}
