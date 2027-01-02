// Marks look drawn by hand with a brush pen: an easy line, now thick, now thin, whose ends run past each other.
// The same mark always comes out the same, so that it stands still while the rest of an answer arrives.
type Point = [number, number];
export type Kind = "circle" | "box" | "underline" | "cross" | "up" | "down" | "left" | "right";

const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

/** One stroke of a brush pen, as the outline of a filled SVG path: a soft curve through all of these points.
 * It is thick or thin with the direction, as with a slanted tip, and with the pressure of the hand, and runs out to a thin end. */
export const brush = (points: Point[], thick: number, random: () => number) => {
  const line: Point[] = [];
  points.slice(1).forEach((to, n) => {
    const [before, from, after] = [points[Math.max(n - 1, 0)], points[n], points[n + 2] ?? to];
    const steps = Math.max(3, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 4));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const at = (k: 0 | 1) => 0.5 * (2 * from[k] + (to[k] - before[k]) * t
        + (2 * before[k] - 5 * from[k] + 4 * to[k] - after[k]) * t * t + (3 * from[k] - before[k] - 3 * to[k] + after[k]) * t ** 3);
      line.push([at(0), at(1)]);
    }
  });
  line.push(points[points.length - 1]);
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const all = lengths[lengths.length - 1] || 1, phase = random() * 2 * Math.PI;
  const [left, right]: [string[], string[]] = [[], []];
  line.forEach(([x, y], i) => {
    const [a, b] = [line[Math.max(i - 1, 0)], line[Math.min(i + 1, line.length - 1)]];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]), done = lengths[i] / all;
    const slant = 0.4 + 0.9 * Math.abs(Math.sin(angle + 0.6));
    const pressure = 1 + 0.2 * Math.sin(lengths[i] / 55 + phase);
    const ends = Math.min(1, 0.4 + lengths[i] / (1.5 * thick)) * (0.3 + 0.7 * Math.min(1, (1 - done) / 0.22) ** 0.8);
    const half = Math.max(1, thick / 2 * slant * pressure * ends);
    const [across, down] = [-Math.sin(angle) * half, Math.cos(angle) * half];
    left.push(`${(x + across).toFixed(1)} ${(y + down).toFixed(1)}`);
    right.push(`${(x - across).toFixed(1)} ${(y - down).toFixed(1)}`);
  });
  return `M${[...left, ...right.reverse()].join("L")}Z`;
};

const TURN: Record<"up" | "down" | "left" | "right", (x: number, y: number) => Point> = {
  up: (x, y) => [x, y], down: (x, y) => [x, 1 - y], left: (x, y) => [y, x], right: (x, y) => [1 - y, x],
};

/** SVG paths, to be filled, for a mark of this size in pixels. Outlines run just outside of it. */
export const sketch = (kind: Kind, width: number, height: number, seed: number): string[] => {
  const random = randomFrom(seed);
  const curve = (points: Point[], thick = Math.min(10, 5.5 + Math.min(width, height) * 0.04)) => brush(points, thick, random);
  const jitter = (most: number) => (random() * 2 - 1) * most;
  if (kind === "circle" || kind === "box") {
    // Once around and a bit further: the line begins outside, comes back inside, and its end flicks out across the
    // beginning. A box is the same gesture, pressed closer to the corners.
    const [rx, ry] = [width / 2 + 10, height / 2 + 10];
    const more = kind === "circle" ? 0.6 : 0.4; // of a turn after the first, in radians
    const power = kind === "circle" ? 1 : 0.42;
    const wander = Math.min(7, 2 + Math.min(width, height) * 0.035);
    const [start, turn, a, b] = [-2.15 + jitter(0.25), 2 * Math.PI + more, random() * 6.28, random() * 6.28];
    const steps = 30;
    return [curve(Array.from({ length: steps + 1 }, (_, i): Point => {
      const t = turn * i / steps, angle = start + t;
      const out = 5 * Math.max(0, 1 - t / 1.2) + (kind === "circle" ? 17 : 13) * Math.max(0, (t - 2 * Math.PI) / more)
        + wander * (0.6 * Math.sin(2 * angle + a) + 0.4 * Math.sin(3 * angle + b));
      const [c, d] = [Math.cos(angle), Math.sin(angle)];
      return [width / 2 + (rx + out) * Math.sign(c) * Math.abs(c) ** power, height / 2 + (ry + out) * Math.sign(d) * Math.abs(d) ** power];
    }))];
  }
  if (kind === "underline") {
    const [from, to] = [-4, width + 8];
    if (width < 100) // small things often stand close together, so the line stays flat
      return [curve([[from, height + 8], [width * (0.35 + jitter(0.1)), height + 12], [width * 0.7, height + 9 + jitter(2)], [to, height + 6]], 8)];
    // A quick line with a loop or two on the way.
    const loops = width > 170 ? 2 : 1, size = 14, pace = 5;
    const base = height + 2 * size + 6;
    const begin = from + (to - from) * (0.42 + jitter(0.06)) - pace * Math.PI * loops;
    const loop = Array.from({ length: loops * 10 + 1 }, (_, i): Point => {
      const angle = i / 10 * 2 * Math.PI, high = size * (i > 10 ? 1.15 : 1);
      return [begin + pace * angle + size * Math.sin(angle), base - high * (1 - Math.cos(angle))];
    });
    const end = loop[loop.length - 1][0];
    return [curve([[from, base - 5], [(from + begin) / 2, base + 1 + jitter(1.5)], ...loop, [(end + to) / 2, base + 2 + jitter(1.5)], [to, base - 9]], 7)];
  }
  if (kind === "cross") {
    const near = (x: number, y: number): Point => [(x + jitter(0.06)) * width, (y + jitter(0.06)) * height];
    return [curve([near(0.1, 0.12), near(0.56, 0.5), near(0.92, 0.9)], 8), curve([near(0.94, 0.06), near(0.46, 0.46), near(0.06, 0.94)], 8)];
  }
  const at = (x: number, y: number): Point => {
    const [u, v] = TURN[kind](x + jitter(0.03), y + jitter(0.02));
    return [u * width, v * height];
  };
  const tip = at(0.5, 0.05);
  const bend = 0.1 * (random() < 0.5 ? -1 : 1);
  return [
    curve([at(0.5 - bend, 0.96), at(0.5 + bend * 0.8, 0.62), at(0.5 + bend * 0.5, 0.32), tip].reverse(), 11), // from the tip, so that it thins out towards the tail
    curve([tip, at(0.3, 0.25), at(0.06, 0.42)], 10), curve([tip, at(0.7, 0.24), at(0.94, 0.4)], 10),
  ];
};
