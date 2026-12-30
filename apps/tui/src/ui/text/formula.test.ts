import { describe, expect, it } from "vite-plus/test";
import { formula } from "./formula.ts";
import { createMarkdown } from "./markdown.ts";

it.each([
  ["E = mc^2", "E = mc²"],
  ["a^2 + b^2 = c^2", "a² + b² = c²"],
  ["x_i^{n+1} \\leq -1", "xᵢⁿ⁺¹ ≤ −1"],
  ["\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}", "∑ᵢ₌₁ⁿ i = (n(n + 1))/2"],
  ["\\frac{1}{2}mv^2", "½mv²"],
  ["2\\frac{1}{2}", "2(1/2)"],
  ["\\pi \\approx 3,14", "π ≈ 3,14"],
  ["3{,}14", "3,14"],
  // Without brackets this would be 1/(3x).
  ["\\frac{a}{3}x", "(a/3)x"],
  ["\\frac{1}{2a}", "1/(2a)"],
  ["\\sqrt{2}x", "(√2)x"],
  ["\\sqrt[3]{x+1}", "∛(x + 1)"],
  ["\\left(\\alpha - \\beta\\right)", "(α − β)"],
  ["f'(x) = \\lim_{h \\to 0} g", null],
  ["\\forall x \\in \\mathbb{R}: \\sin^2 x + \\cos^2 x = 1", "∀x ∈ ℝ: sin² x + cos² x = 1"],
  ["90^\\circ", "90°"],
  ["\\hat{x}", "x\u0302"],
  ["O(n \\log n)", "O(n log n)"],
  ["\\{ x \\mid x > 0 \\}", "{x ∣ x > 0}"],
  ["\\text{Kosten} = 3", "Kosten = 3"],
  ["x=1\\quad y=2", "x = 1  y = 2"],
  ["x > 0 \\quad\\Rightarrow\\quad y > 0", "x > 0  ⇒  y > 0"],
  ["1\\ 2", "1 2"],
  ["\\frac{a}{b}\\,x", "(a/b) x"],
  ["\\frac{a}{b}!", "(a/b)!"],
  ["\\sqrt{2}!", "(√2)!"],
  ["\\sqrt{x+1}!", "(√(x + 1))!"],
  ["\\sqrt{x^2}", "√(x²)"],
  ["a \\div \\frac{b}{c}", "a ÷ (b/c)"],
  ["\\text{revenue}-\\text{cost}", "revenue − cost"],
  ["\\sin -x", "sin −x"],
  ["|-x| - 1", "|−x| − 1"],
])("%s", (tex, shown) => {
  expect(formula(tex)).toBe(shown);
});

it.each([
  // No small q, no small comma, no star above.
  "x^q",
  "a_{i,j}",
  "x^*",
  "\\sqrt[5]{x}",
  "\\begin{matrix} a & b \\end{matrix}",
  "\\mathbf{v}",
  "\\unknown{x}",
  "\\frac{a}{b}^2",
  "\\frac{a}{b}'",
  "\\sqrt{x+1}^2",
  "\\sqrt{2}^\\circ",
  // The rest of `$a/$b`, and signs of a programming language.
  "a/",
  "5,",
  "5 (4",
  ".",
  "x=",
  "a != b",
  "a -> b",
  "a == b",
  "|x",
  "x^{2^n}",
  "{x",
  "",
  // Money, not mathematics.
  "5, or US",
  "20 for you and ",
])("leaves %s as it was written", (tex) => {
  expect(formula(tex)).toBe(null);
});

describe("in Markdown", () => {
  const draw = (text: string, options = {}) => {
    const block = createMarkdown("a", { gutter: 0, ...options });
    block.update(text);
    return block
      .lines(60)
      .map(({ spans }) => spans.map((span) => span.text).join(""))
      .join("\n");
  };

  it("shows a formula in a sentence and one of its own, or all of it as written", () => {
    expect(draw("So $a_1 * b_1 * c$ is it.")).toBe("So $a_1 * b_1 * c$ is it.");
    expect(draw("So $a_1 \\le b_1$ is it.", { formula })).toBe("So a₁ ≤ b₁ is it.");
    expect(draw("So $a_{i,j} * b_{i,j}$ is it.", { formula })).toBe(
      "So $a_{i,j} * b_{i,j}$ is it.",
    );
    expect(draw("Then\n\n$$\nx^2\n= 4\n$$\n\nand on.", { formula })).toBe(
      "Then\n\nx² = 4\n\nand on.",
    );
    expect(draw("$$\na_{i,j}\n= 4\n$$")).toBe("$$\na_{i,j}\n= 4\n$$");
  });

  it("leaves money and code alone", () => {
    for (const text of [
      "It costs $5 or $10 a day.",
      "From $5/$10 on",
      "US$ and $x",
      "`$x^2$` is code",
    ])
      expect(draw(text, { formula })).toBe(text);
  });

  it("keeps every dollar sign of what may be something else", () => {
    for (const text of [
      "Copy $a/$b to there.",
      "set $x=$y",
      "echo $x$y",
      "echo $x-$y, $a.$(date) and ${a}/${b}",
      "ends with (a|b)$|c$ here",
      "for each $x$th",
      "$x and\n$y$z",
      "$5 for the link of $a://b$",
    ])
      expect(draw(text, { formula })).toBe(text.replace("\n", " "));
    expect(draw("Copy $a*b/$c*d", { formula })).toBe("Copy $a*b/$c*d");
    expect(draw("(See $x$, $\\{x\\}$-like, 当$x$时.)", { formula })).toBe(
      "(See x, {x}-like, 当x时.)",
    );
  });

  it("does not take a formula for one before its end is there", () => {
    const block = createMarkdown("a", { gutter: 0, formula });
    const text = () =>
      block
        .lines(60)
        .map(({ spans }) => spans.map((span) => span.text).join(""))
        .join("\n");
    block.update("See $x^2", true);
    expect(text()).toBe("See $x^2");
    block.update("See $x^2$ there", true);
    expect(text()).toBe("See x² there");
  });
});
