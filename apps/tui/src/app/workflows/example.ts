/** What to do when there is no workflow yet. */
import { bold, paragraph, quiet } from "../../ui/blocks/text.ts";
import type { Line } from "../../ui/types.ts";
import { row } from "../conversation/rows.ts";

export const GUIDE = "https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md";

/** The example as the start of a file of its own, because two files cannot have the same workflow. */
export const startOf = (name: string) =>
  EXAMPLE.replace('"hello"', JSON.stringify(name.replace(/\.\w+$/u, "")));

/** Asks one question and ends with the answer. T3 gives it `T3`, `Effect`, `Schema` and `Option`. */
export const EXAMPLE = `const { workflow, ask } = T3;

export default workflow(
  "hello",
  { version: 1, payload: Schema.Struct({ name: Schema.String }) },
  Effect.fn(function* ({ name }) {
    const answer = yield* ask("go", {
      title: \`Go on with \${name}?\`,
      choices: ["Yes", "No"],
    });
    return { said: Option.isSome(answer) ? answer.value.choice : "nothing" };
  }),
);
`;
export const START = `t3 workflow start hello --input '{"name":"the first one"}' --key first`;

export const exampleLines = (machine: string, width: number): ReadonlyArray<Line> => [
  ...paragraph(
    `No workflow yet. Each is a file in ~/.t3/workflows on ${machine}, for example hello.ts. Enter writes it in your editor, m copies it:`,
    width,
  ),
  row(null, []),
  ...EXAMPLE.trimEnd()
    .split("\n")
    .map((line) => row(null, [{ text: line }])),
  row(null, []),
  ...paragraph([bold("It starts there with")], width),
  ...paragraph([quiet(START)], width),
];
