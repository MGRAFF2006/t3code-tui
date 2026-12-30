/**
 * A formula in TeX as one line of Unicode, or null when any part of it has no exact form there. A formula that is only
 * half translated would say something else, so then all of it stays as it was written. Pure.
 */

type Kind =
  | "atom"
  | "operator"
  | "relation"
  | "open"
  | "close"
  | "punctuation"
  | "fraction"
  | "root"
  | "name"
  /** From `\text`: a value, while a `name` such as `sin` waits for one. */
  | "word"
  | "space";
interface Token {
  readonly text: string;
  readonly kind: Kind;
}

const table = (kind: Kind, words: string): ReadonlyArray<readonly [string, Token]> =>
  words
    .trim()
    .split(/\s+/u)
    .map((pair) => {
      const at = pair.lastIndexOf(":");
      return [pair.slice(0, at), { text: pair.slice(at + 1), kind }] as const;
    });

const COMMANDS: ReadonlyMap<string, Token> = new Map([
  ...table(
    "atom",
    `alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ lambda:λ mu:μ
     nu:ν xi:ξ pi:π varpi:ϖ rho:ρ varrho:ϱ sigma:σ varsigma:ς tau:τ upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω
     Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω infty:∞ partial:∂ nabla:∇
     forall:∀ exists:∃ nexists:∄ emptyset:∅ varnothing:∅ ell:ℓ hbar:ℏ Re:ℜ Im:ℑ aleph:ℵ angle:∠ top:⊤ bot:⊥ neg:¬
     lnot:¬ prime:′ degree:° dots:… ldots:… cdots:⋯ %:% #:# &:& _:_ $:$`,
  ),
  ...table(
    "operator",
    `cdot:· times:× div:÷ pm:± mp:∓ ast:∗ star:⋆ circ:∘ bullet:∙ cup:∪ cap:∩ setminus:∖ wedge:∧ land:∧ vee:∨ lor:∨
     oplus:⊕ ominus:⊖ otimes:⊗ odot:⊙`,
  ),
  ...table(
    "relation",
    `le:≤ leq:≤ ge:≥ geq:≥ ne:≠ neq:≠ ll:≪ gg:≫ approx:≈ equiv:≡ sim:∼ simeq:≃ cong:≅ propto:∝ in:∈ notin:∉ ni:∋
     subset:⊂ subseteq:⊆ supset:⊃ supseteq:⊇ to:→ rightarrow:→ leftarrow:← leftrightarrow:↔ Rightarrow:⇒ Leftarrow:⇐
     Leftrightarrow:⇔ iff:⇔ implies:⇒ mapsto:↦ uparrow:↑ downarrow:↓ perp:⊥ parallel:∥ mid:∣ vdash:⊢ models:⊨
     therefore:∴ because:∵`,
  ),
  ...table("name", `sum:∑ prod:∏ coprod:∐ int:∫ iint:∬ iiint:∭ oint:∮ bigcup:⋃ bigcap:⋂`),
  ...table(
    "name",
    `sin:sin cos:cos tan:tan cot:cot sec:sec csc:csc arcsin:arcsin arccos:arccos arctan:arctan sinh:sinh cosh:cosh
     tanh:tanh log:log ln:ln lg:lg exp:exp min:min max:max sup:sup inf:inf lim:lim det:det dim:dim ker:ker gcd:gcd
     arg:arg deg:deg`,
  ),
  ...table("open", `{:{ langle:⟨ lfloor:⌊ lceil:⌈`),
  ...table("close", `}:} rangle:⟩ rfloor:⌋ rceil:⌉`),
  ...table("atom", `|:‖`),
]);
/** They only say how large something is. */
const LAYOUT = new Set([
  ..."left right big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr displaystyle textstyle limits nolimits".split(
    " ",
  ),
  "!",
]);
/** Between two statements. It becomes two spaces when single ones have been counted. */
const GAP = "\0";
const SPACES: ReadonlyMap<string, string> = new Map([
  ...[...",:;> "].map((name) => [name, " "] as const),
  ["quad", GAP],
  ["qquad", GAP],
]);
const PLAIN = new Set(["text", "mathrm", "textrm", "operatorname", "mathit"]);
const DOUBLE: Readonly<Record<string, string>> = {
  C: "ℂ",
  H: "ℍ",
  N: "ℕ",
  P: "ℙ",
  Q: "ℚ",
  R: "ℝ",
  Z: "ℤ",
};
/** One of these behind a letter stands above it. */
const ABOVE: Readonly<Record<string, string>> = {
  hat: "\u0302",
  bar: "\u0304",
  overline: "\u0304",
  dot: "\u0307",
  ddot: "\u0308",
  tilde: "\u0303",
};

const pairs = (from: string, to: string) => {
  const targets = [...to];
  return new Map([...from].map((letter, index) => [letter, targets[index]!]));
};
const UP = pairs(
  "0123456789+−=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVWβγδθ",
  "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᵝᵞᵟᶿ",
);
const DOWN = pairs(
  "0123456789+−=()aehijklmnoprstuvxβγρφχ",
  "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓᵦᵧᵨᵩᵪ",
);
const HALVES: Readonly<Record<string, string>> = {
  "1/2": "½",
  "1/3": "⅓",
  "2/3": "⅔",
  "1/4": "¼",
  "3/4": "¾",
  "1/5": "⅕",
  "1/6": "⅙",
  "1/8": "⅛",
};

const LONGEST = 400;
/** Thrown by any part that has no exact form. */
const NO_FORM = new Error("no exact form");

/** A script or a prime behind these would belong to the last sign only, and the brackets are not in the source. */
const TAKES_NONE = /^[√∛∜½⅓⅔¼¾⅕⅙⅛]/u;
const RAISED = new RegExp(`[${[...UP.values()].join("")}′°]`, "u");

/** Nothing around it can be read as a part of it. */
const isWhole = (tokens: ReadonlyArray<Token>, text: string) =>
  tokens.length === 1 && (/^\d+(?:\.\d+)?$/u.test(text) || tokens[0]!.kind === "atom");

function read(tex: string): ReadonlyArray<Token> {
  let at = 0;
  const skip = () => {
    while (/\s/u.test(tex[at] ?? "")) at += 1;
  };
  /** The source between braces, or the one sign that stands for a group. */
  const group = (): string => {
    skip();
    if (tex[at] !== "{") {
      const [one] = /^(?:\\(?:[a-zA-Z]+|.)|[^\\{}^_])/su.exec(tex.slice(at)) ?? [];
      if (one === undefined) throw NO_FORM;
      at += one.length;
      return one;
    }
    let depth = 0;
    for (let end = at; end < tex.length; end += 1) {
      if (tex[end] === "\\") end += 1;
      else if (tex[end] === "{") depth += 1;
      else if (tex[end] === "}" && --depth === 0) {
        const inside = tex.slice(at + 1, end);
        at = end + 1;
        return inside;
      }
    }
    throw NO_FORM;
  };
  const tokens: Array<Token> = [];
  const add = (text: string, kind: Kind) => tokens.push({ text, kind });

  /** What a script or a prime goes to. */
  const base = (): Token => {
    const before = tokens.pop();
    if (!before || before.kind === "space" || before.kind === "fraction") throw NO_FORM;
    if (TAKES_NONE.test(before.text)) throw NO_FORM;
    return before;
  };
  const script = (map: ReadonlyMap<string, string>, isUp: boolean) => {
    const inside = read(group());
    const text = inside.map((token) => token.text).join("");
    if (inside.length === 0) throw NO_FORM;
    const before = base();
    if (isUp && (text === "∘" || text === "°")) return add(`${before.text}°`, before.kind);
    if (isUp && /^′+$/u.test(text)) return add(before.text + text, before.kind);
    const small = [...text].map((letter) => map.get(letter));
    if (small.includes(undefined)) throw NO_FORM;
    add(before.text + small.join(""), before.kind);
  };
  const command = (name: string) => {
    if (LAYOUT.has(name)) {
      if (name === "left" || name === "right") {
        skip();
        // An empty delimiter only closes the pair.
        if (tex[at] === ".") at += 1;
      }
      return;
    }
    const space = SPACES.get(name);
    if (space !== undefined) {
      add(space, "space");
      return;
    }
    if (PLAIN.has(name)) {
      const words = group();
      if (/[\\{}$^_]/u.test(words)) throw NO_FORM;
      add(
        name === "text" || name === "textrm" ? words : words.trim(),
        name === "operatorname" ? "name" : "word",
      );
      return;
    }
    if (name === "mathbb") {
      const letter = DOUBLE[group()];
      if (letter === undefined) throw NO_FORM;
      add(letter, "atom");
      return;
    }
    const above = ABOVE[name];
    if (above !== undefined) {
      const [one, ...more] = read(group());
      if (!one || more.length > 0 || [...one.text].length !== 1) throw NO_FORM;
      add(one.text + above, "atom");
      return;
    }
    if (name === "frac" || name === "tfrac" || name === "dfrac") {
      const [top, bottom] = [read(group()), read(group())].map((side) => {
        const text = join(side);
        return isWhole(side, text) ? text : `(${text})`;
      });
      const text = `${top}/${bottom}`;
      // `2½` is two and a half, not two times a half.
      const isMixed = /\d$/u.test(tokens.at(-1)?.text ?? "");
      if (HALVES[text] && !isMixed) add(HALVES[text], "atom");
      else add(text, "fraction");
      return;
    }
    if (name === "sqrt") {
      skip();
      const [index, digit] = /^\[\s*(\d)\s*\]/u.exec(tex.slice(at)) ?? [];
      if (tex[at] === "[" && index === undefined) throw NO_FORM;
      at += index?.length ?? 0;
      const sign = { "2": "√", "3": "∛", "4": "∜" }[digit ?? "2"];
      if (sign === undefined) throw NO_FORM;
      const inside = read(group());
      const text = join(inside);
      // `√x²` would be the square of the root.
      if (isWhole(inside, text) && !RAISED.test(text)) add(sign + text, "root");
      else add(`${sign}(${text})`, "atom");
      return;
    }
    const known = COMMANDS.get(name);
    if (!known) throw NO_FORM;
    tokens.push(known);
  };

  while (at < tex.length) {
    const rest = tex.slice(at);
    const [, name] = /^\\([a-zA-Z]+|[^a-zA-Z])/su.exec(rest) ?? [];
    if (name !== undefined) {
      at += name.length + 1;
      command(name);
      continue;
    }
    const letter = String.fromCodePoint(tex.codePointAt(at)!);
    if (/\s/u.test(letter)) at += 1;
    else if (letter === "^" || letter === "_") {
      at += 1;
      script(letter === "^" ? UP : DOWN, letter === "^");
    } else if (letter === "{") {
      const inside = group();
      // `3{,}14` is one number.
      if (inside === ",") add(",", "atom");
      else tokens.push(...read(inside));
    } else if (/\d/u.test(letter)) {
      const [number] = /^\d+(?:[.,]\d+)*/u.exec(rest)!;
      at += number.length;
      add(number, "atom");
    } else if (/\p{L}/u.test(letter)) {
      // Words between dollar signs are a sentence about money, not a formula.
      const [word] = /^\p{L}+/u.exec(rest)!;
      const next = /^\s+(\p{L}+)/u.exec(rest.slice(word.length))?.[1] ?? "";
      if (word.length > 2 || (next !== "" && word.length + next.length > 2)) throw NO_FORM;
      at += letter.length;
      add(letter, "atom");
    } else {
      at += letter.length;
      if (letter === "-") add("−", "operator");
      else if (letter === "*") add("∗", "operator");
      else if (letter === "+") add(letter, "operator");
      else if ("=<>".includes(letter)) add(letter, "relation");
      else if ("([".includes(letter)) add(letter, "open");
      else if (")]".includes(letter)) add(letter, "close");
      else if (",;:!".includes(letter)) add(letter, letter === "!" ? "close" : "punctuation");
      else if (letter === "'") {
        const before = base();
        add(`${before.text}′`, before.kind);
      } else if ("/|.".includes(letter)) add(letter, "atom");
      else throw NO_FORM;
    }
  }
  return tokens;
}

const isPart = (token: Token | undefined) =>
  token !== undefined && ["atom", "fraction", "root", "name", "word", "open"].includes(token.kind);
const isRatherCode = (before: Token | undefined, token: Token) =>
  "=<>".includes(token.text) &&
  before !== undefined &&
  (before.kind === "operator" || before.kind === "relation" || ":!".includes(before.text));

const isNamed = (token: Token | undefined) => token?.kind === "name" || token?.kind === "word";

function join(tokens: ReadonlyArray<Token>): string {
  let text = "";
  let bars = 0;
  const near = (from: number, by: 1 | -1): Token | undefined => {
    let at = from + by;
    while (tokens[at]?.text === " ") at += by;
    return tokens[at];
  };
  tokens.forEach((token, index) => {
    const before = near(index, -1);
    const next = near(index, 1);
    // `->`, `==`, `!=`, `:=` and `+=` are no TeX, and with room between them they would say something else.
    if (isRatherCode(before, token)) throw NO_FORM;
    if (token.kind === "space") {
      text += token.text;
      return;
    }
    const isBar = token.text === "|" || token.text === "‖";
    const isBehindBar = (before?.text === "|" || before?.text === "‖") && bars % 2 === 1;
    if (isBar) bars += 1;
    // A sign in front of something belongs to it.
    const isSign =
      token.kind === "operator" &&
      (before === undefined ||
        isBehindBar ||
        !["atom", "close", "fraction", "root", "word"].includes(before.kind));
    if (token.kind === "relation" || (token.kind === "operator" && !isSign)) {
      text = `${text.trimEnd()} ${token.text} `;
      return;
    }
    if (token.kind === "punctuation") {
      text = `${text.trimEnd()}${token.text} `;
      return;
    }
    const isLoose =
      (token.kind === "fraction" || token.kind === "root") &&
      (isPart(next) ||
        (before !== undefined &&
          (isPart(before) || before.kind === "close" || before.text === "÷") &&
          before.kind !== "open"));
    // Without brackets the factorial would be a part of it.
    const isTaken =
      (token.kind === "fraction" || /^[√∛∜]/u.test(token.text)) &&
      (next?.text === "!" || (token.kind === "atom" && next?.kind === "open"));
    // `sin x`, but `sin(x)` and `xᵢ`.
    const isApart =
      text !== "" &&
      !/[\s\0]$/u.test(text) &&
      ((isNamed(before) && token.kind !== "open" && token.kind !== "close") ||
        (isNamed(token) && (before?.kind === "atom" || before?.kind === "close")));
    text += `${isApart ? " " : ""}${isLoose || isTaken ? `(${token.text})` : token.text}`;
  });
  return text.trim();
}

/** `$a/$` in a sentence is the end of one shell variable and the beginning of the next. */
function isUnfinished(tokens: ReadonlyArray<Token>): boolean {
  const first = tokens[0];
  const last = tokens.at(-1);
  if (tokens.every(({ kind }) => ["punctuation", "open", "close", "space"].includes(kind)))
    return true;
  if (!first || !last || tokens.length === 1)
    return first !== undefined && "/|.".includes(first.text);
  // `$5 (4$)`: the bracket goes on in the sentence.
  const countOf = (kind: Kind) =>
    tokens.filter((token) => token.kind === kind && token.text !== "!").length;
  if (countOf("open") !== countOf("close")) return true;
  const bars = tokens.filter(({ text }) => text === "|").length;
  return (
    ["operator", "relation", "open", "punctuation"].includes(last.kind) ||
    first.kind === "punctuation" ||
    [first.text, last.text].includes("/") ||
    ([first.text, last.text].includes("|") && bars % 2 === 1)
  );
}

export function formula(tex: string): string | null {
  if (tex.length > LONGEST) return null;
  try {
    const tokens = read(tex);
    if (isUnfinished(tokens)) return null;
    const text = join(tokens)
      .replace(/ {2,}/gu, " ")
      .replace(/ *\0[ \0]*/gu, "  ")
      .trim();
    return text === "" ? null : text;
  } catch (error) {
    if (error === NO_FORM) return null;
    throw error;
  }
}
