export const DEMOS = [
  "live",
  "slow",
  "failing",
  "offline",
  "cached",
  "many",
  "none",
  "refused",
  "first",
  "away",
  "silent",
] as const;
export type Demo = (typeof DEMOS)[number];
export const isDemo = (name: string): name is Demo =>
  (DEMOS as ReadonlyArray<string>).includes(name);
