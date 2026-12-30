/** Makes a value again only when something it is made from is another than last time. */
export function remembered<T>(): (by: ReadonlyArray<unknown>, make: () => T) => T {
  let known: { readonly by: ReadonlyArray<unknown>; readonly value: T } | null = null;
  return (by, make) => {
    const isSame =
      known?.by.length === by.length && known.by.every((value, index) => value === by[index]);
    if (known === null || !isSame) known = { by, value: make() };
    return known.value;
  };
}
