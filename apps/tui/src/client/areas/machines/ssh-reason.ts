/** Why a T3 Code that was started over SSH did not come up, out of what its log said there. Pure. */
import * as NodeUtil from "node:util";
import { plainly, withoutSecrets } from "../../secrets.ts";

/** T3's launch script says this and then prints the end of the log. */
const NOT_READY = "did not become ready on";
const MOST = 300;
const LAST = 2;

/** null when it was something else, such as SSH itself. The log can hold a link with a code in it, so nothing of it goes on as it is. */
export function startProblem(output: string, machine: string, version: string): string | null {
  const [first, ...log] = output.slice(Math.max(0, output.indexOf(NOT_READY))).split("\n");
  if (first?.startsWith(NOT_READY) !== true) return null;
  const lines = log
    .map((line) => plainly(withoutSecrets(NodeUtil.stripVTControlCharacters(line))).trim())
    // The rest of a QR code.
    .filter((line) => /\p{L}{2}/u.test(line) && !/[█▀▄]/u.test(line));
  const about = lines.find((line) =>
    /database migration|migration history|V2 preview/iu.test(line),
  );
  if (about !== undefined) {
    const said =
      /^.*?\.(?=\s|$)/u.exec(about.slice(Math.max(0, about.indexOf("This "))))?.[0] ?? about;
    return `T3 Code ${version} does not fit the data on ${machine} and did not start. Its data is as it was. Start the one there that ran last. T3 says: ${said}`;
  }
  const last = lines.slice(-LAST).join(" ").slice(0, MOST);
  return last === ""
    ? `T3 Code ${version} did not start on ${machine}, and its log says nothing.`
    : `T3 Code ${version} did not start on ${machine}. Its log ends with: ${last}`;
}
