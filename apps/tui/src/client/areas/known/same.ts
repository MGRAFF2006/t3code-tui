/** Whether what answers behind a host is the machine somebody chose. T3 only has ids, and a T3 Code that was set up anew has another one. */
import type { Answer } from "../../who.ts";

export const isSameName = (one: string, other: string): boolean =>
  one.toLowerCase() === other.toLowerCase();

/**
 * `ask`: only the names are equal, and many machines are called `ubuntu`. Taking the wrong one would also hide the right one,
 * so a person has to say it.
 */
export function sameMachine(input: {
  /** The id it had. null: nothing was known but the host. */
  readonly expected: string | null;
  readonly name: string;
  /** What `ssh` calls it. */
  readonly host: string;
  readonly answer: Pick<Answer, "environmentId" | "label">;
  /** Which machine this client found behind each host of `ssh` the last time. */
  readonly seen: Readonly<Record<string, string>>;
  /** New ids for old ones, as they were found or as somebody said. */
  readonly renewed: Readonly<Record<string, string>>;
}): "same" | "ask" | "other" {
  const { expected, name, host, answer, seen, renewed } = input;
  if (expected === null || answer.environmentId === expected) return "same";
  if (seen[host] === expected || renewed[expected] === answer.environmentId) return "same";
  return isSameName(answer.label, name) ? "ask" : "other";
}

/** The T3 in between does not reach it. `answered`: who is at the addresses of its link, asked from this computer. */
export function whyOutOfReach(input: {
  readonly through: string;
  readonly name: string;
  readonly environmentId: string;
  readonly answered: ReadonlyArray<Pick<Answer, "environmentId" | "label"> | null>;
  readonly hasSsh: boolean;
}): string {
  const { through, name, environmentId, answered, hasSsh } = input;
  const there = answered.filter((answer) => answer !== null);
  const isThere = there.some((answer) => answer.environmentId === environmentId);
  const other = isThere ? undefined : there[0];
  if (other === undefined) return `${through} does not reach ${name} now.`;
  const next = `${hasSsh ? "Connect it over SSH" : `Connect it by a link from ${name}`}, or link the two again on ${through}.`;
  return there.some(({ label }) => isSameName(label, name))
    ? `${name} was set up anew, so the link that ${through} has to it no longer works. ${next}`
    : `At the address of ${name} is ${other.label} now, so the link that ${through} has to it no longer works.`;
}
