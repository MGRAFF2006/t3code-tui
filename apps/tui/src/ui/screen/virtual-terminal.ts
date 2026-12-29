/** A terminal in memory: takes the bytes of the renderer and shows what a person would see. For tests. */
import { step, stepEnd, stepWidth } from "../text/cells.ts";

export interface VirtualCell {
  /** Empty for the second half of a wide character. */
  text: string;
  /** Parameters of the last style sequence, such as "0;1;38;2;1;2;3". */
  style: string;
  link: string;
}

const blank = (style = "0"): VirtualCell => ({ text: " ", style, link: "" });
const SEQUENCE =
  /\x1b(?:\[([<>=?]?[\d;:]*)([A-Za-z])|\](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)|[_P][^\x1b]*\x1b\\)/y;

export class VirtualTerminal {
  cells: Array<Array<VirtualCell>> = [];
  columns: number;
  rows: number;
  private x = 0;
  private y = 0;
  private style = "0";
  private link = "";

  constructor(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
    this.clear();
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    // A real terminal reflows. What stays is garbage that the renderer has to replace.
    this.cells = Array.from({ length: rows }, () =>
      Array.from({ length: columns }, () => ({ ...blank(), text: "#" })),
    );
  }

  write(bytes: string): void {
    let at = 0;
    while (at < bytes.length) {
      if (bytes[at] !== "\x1b") {
        const next = bytes.indexOf("\x1b", at);
        const text = bytes.slice(at, next === -1 ? undefined : next);
        this.print(text);
        at += text.length;
        continue;
      }
      SEQUENCE.lastIndex = at;
      const found = SEQUENCE.exec(bytes);
      if (!found) throw new Error(`unknown sequence ${JSON.stringify(bytes.slice(at, at + 20))}`);
      at = SEQUENCE.lastIndex;
      this.obey(found[1] ?? "", found[2], found[3], found[4] ?? "");
    }
  }

  text(): string {
    return this.cells
      .map((row) =>
        row
          .map((cell) => cell.text)
          .join("")
          .trimEnd(),
      )
      .join("\n");
  }

  private clear(): void {
    this.cells = Array.from({ length: this.rows }, () =>
      Array.from({ length: this.columns }, () => blank()),
    );
  }

  private obey(
    parameters: string,
    final: string | undefined,
    command: string | undefined,
    value: string,
  ): void {
    if (command === "8") this.link = value.slice(value.indexOf(";") + 1);
    else if (final === "m") this.style = parameters || "0";
    else if (final === "J") this.clear();
    else if (final === "K")
      for (let x = this.x; x < this.columns; x++) this.set(x, blank(this.style));
    else if (final === "H") {
      const [row = 1, column = 1] = parameters.split(";").map(Number);
      this.x = column - 1;
      this.y = row - 1;
    } else if (final !== undefined) throw new Error(`unknown sequence ${parameters}${final}`);
  }

  private set(x: number, cell: VirtualCell): void {
    const row = this.cells[this.y]!;
    if (row[x]?.text === "" && x > 0) row[x - 1]!.text = " ";
    if (row[x + 1]?.text === "") row[x + 1]!.text = " ";
    row[x] = cell;
  }

  private print(text: string): void {
    for (let at = 0; at < text.length; at = stepEnd) {
      step(text, at);
      const width = stepWidth;
      if (this.x + width > this.columns)
        throw new Error(`wrote over the edge at ${this.x},${this.y}`);
      const { style, link } = this;
      this.set(this.x, { text: text.slice(at, stepEnd), style, link });
      if (width === 2) this.set(this.x + 1, { text: "", style, link });
      if (width === 2) this.cells[this.y]![this.x]!.text = text.slice(at, stepEnd);
      this.x += width;
    }
  }
}
