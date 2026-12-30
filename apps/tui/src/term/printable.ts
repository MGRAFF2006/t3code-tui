/**
 * Text from anywhere for a terminal nobody draws in any more: control characters stand as `\\x1b`, so that a message of a
 * server or a name of a file cannot move the cursor, set the title or fill the clipboard. Line ends and tabs stay.
 */
export const printable = (text: string): string =>
  text
    // Colours are left out.
    .replace(/\x1b\[[\d;]*m/gu, "")
    .replace(
      /[\x00-\x08\x0b-\x1f\x7f-\x9f]/gu,
      (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, "0")}`,
    );
