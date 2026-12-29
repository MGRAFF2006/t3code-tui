/** Grapheme break classes (UAX #29), reduced to what the rules need. */
export const CLASS = {
  other: 0,
  control: 1,
  /** Extends a cluster and may stand between an Indic consonant and its linker. */
  extend: 2,
  /** Extends a cluster but breaks an Indic conjunct, such as the zero-width non-joiner. */
  extendPlain: 3,
  linker: 4,
  joiner: 5,
  region: 6,
  prepend: 7,
  spacing: 8,
  hangulL: 9,
  hangulV: 10,
  hangulT: 11,
  hangulLV: 12,
  hangulLVT: 13,
  pictograph: 14,
  consonant: 15,
} as const;

export type ClassName = keyof typeof CLASS;
