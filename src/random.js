/** Random numbers from a seed: the same seed always gives the same ones. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, random) {
  const a = [...list];
  for (let n = a.length - 1; n > 0; n -= 1) {
    const k = Math.floor(random() * (n + 1));
    [a[n], a[k]] = [a[k], a[n]];
  }
  return a;
}
