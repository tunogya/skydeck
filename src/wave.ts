export const DOT = 2;
const taper = [1, 0.86, 0.94, 0.68, 0.48, 0.24];
const centre = taper.length - 1;

/** Audio arrives every 100 ms. Each peak travels one bar every 50 ms, fading towards the edges. */
export function waveHeights(levels: number[] = [], tick = 0) {
  return Array.from({ length: centre * 2 + 1 }, (_, i) => {
    const distance = Math.abs(i - centre);
    const age = Math.floor(distance / 2);
    const level = levels[age] ?? 0;
    const volume = distance % 2 ? (level + (levels[age + 1] ?? 0)) / 2 : level;
    // Keep a sustained vowel moving a little, but let a quiet mic settle into exact circles.
    const ripple = 0.82 + 0.18 * Math.cos(tick * 0.85 - distance * 2.3 + (i - centre) * 0.4);
    return DOT + 32 * taper[distance] * ripple * volume;
  });
}

export function microphoneWave() {
  let tick = 0;
  const levels: number[] = [];
  return (level: number) => {
    levels.unshift(Math.max(0, Math.min(1, (level - 0.06) / 0.94)));
    levels.length = Math.min(levels.length, 4);
    return waveHeights(levels, tick++);
  };
}
