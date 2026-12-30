/** What is wrong with the address of a receiver, if this setting is one. */
export const notAnAddress = (id: string, value: unknown): string | null =>
  id.startsWith("observability.") && value !== "" && !/^https?:\/\/./iu.test(String(value))
    ? "An address starts with http:// or https://. Empty turns it off."
    : null;
