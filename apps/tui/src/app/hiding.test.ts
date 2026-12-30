import { expect, it } from "vite-plus/test";
import { hiddenIn, hide } from "./hiding.ts";

const shown = (rows: ReadonlyArray<string>) => {
  const cells = rows.map((row) => [...row]);
  for (const { x, y, width } of hiddenIn(rows)) cells[y]!.fill("•", x, x + width);
  return cells.map((row) => row.join(""));
};

it("hides mail, addresses, keys and tokens, and leaves what only looks like them", () => {
  expect(hide("mathis@example.com on 192.0.2.14")).toBe("•••••••••••••••••• on ••••••••••");
  expect(hide("sk-ant-api03-abcdefgh and token=RET7J9SZSEW9")).not.toMatch(/abcdefgh|RET7/u);
  expect(hide("http://127.0.0.1:7641/pair#token=RET7J9SZSEW9")).not.toContain("RET7");
  for (const text of ["12:30:15", "3 threads", "src/app/hiding.ts:12", "feat/penalty-keys"])
    expect(hide(text)).toBe(text);
});

it("finds one part, not two, where a key goes on in the next row", () => {
  const found = hiddenIn(["ghp_abcdefghijklmnop", "qrstuvwxyz0123456789", "a@example.com"]);
  expect(found.map(({ goesOn }) => goesOn)).toEqual([false, true, false]);
});

it("hides a key that goes on in the next row, but not what stands beside it", () => {
  const key = "ghp_abcdefghijklmnop";
  const rest = "qrstuvwxyz0123456789";
  expect(
    shown([` list      │${key}`, ` a thread  │${rest}`, ` another   │ and more words`]),
  ).toEqual([
    ` list      │${"•".repeat(20)}`,
    ` a thread  │${"•".repeat(20)}`,
    ` another   │ and more words`,
  ]);
});
