import { upgradeLegacyContextMessage } from "@t3tools/shared/composerContextLegacy";
import { expect, it } from "vite-plus/test";
import { fromText, join, ofPiece } from "../../ui/editor/document.ts";
import {
  nameOfMessage,
  partOf,
  readable,
  terminalPiece,
  textOf,
  withContexts,
} from "./contexts.ts";

it("keeps terminal output through the draft and says it as T3's other clients read it", () => {
  const one = partOf("Terminal 1", ["$ pnpm test", "", "\x1b[31m1 failed\x1b[0m"], 3);
  const other = partOf("Terminal 1", ["$ ls"], 30);
  const document = join(
    fromText("Why "),
    ofPiece(terminalPiece(other)),
    fromText(" and "),
    ofPiece(terminalPiece(one)),
    fromText("?"),
  );
  const text = textOf(document);
  expect(withContexts(text, fromText)).toEqual(document);
  expect(readable(text)).toBe("Why [Terminal 1, line 30] and [Terminal 1, lines 3-5]?");
  expect(upgradeLegacyContextMessage(text).records).toMatchObject([
    { kind: "terminal", lineStart: 30, lineEnd: 30, text: "$ ls" },
    { kind: "terminal", lineStart: 3, lineEnd: 5, text: "$ pnpm test\n\n1 failed" },
  ]);
});

it("reads references of the other clients and hands them back unchanged", () => {
  const text = "As in [Fix the clock](t3-context://v1/thread/thread_1), please";
  expect(readable(text)).toBe("As in [Thread: Fix the clock], please");
  expect(textOf(withContexts(text, fromText))).toBe(text);
});

it("names a message by its own words, else by those of its comment, else by how many there are", () => {
  const comment = (path: string, text: string) =>
    `<review_comment sectionId="working" filePath="${path}" startIndex="1" endIndex="1" rangeLabel="+4">\n${text}\n\`\`\`diff\n+a\n\`\`\`\n</review_comment>`;
  const one = comment("src/timer.ts", "Why?\nReally");
  expect(nameOfMessage(one)).toBe("Why?");
  expect(nameOfMessage(`${one}\n\nPlease fix these`)).toBe("Please fix these");
  expect(nameOfMessage(`${one}\n\n${comment("src/timer.ts", "And?")}`)).toBe(
    "2 comments on timer.ts",
  );
  expect(nameOfMessage(`${one}\n\n${comment("src/bell.ts", "And?")}`)).toBe(
    "2 comments on 2 files",
  );
  expect(nameOfMessage("")).toBe("");
});
