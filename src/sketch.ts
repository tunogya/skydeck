// Marks look drawn by hand with a marker: lines wander a little, swell slightly where the hand presses, and their ends
// run past each other. The same mark always comes out the same, so that it stands still while an answer arrives.
export type Point = [number, number];
export type Kind = "circle" | "box" | "underline" | "cross" | "up" | "down" | "left" | "right" | "drag" | "route";
/** How the coach feels about it, which shows in the strokes. */
export type Mood = "delight" | "alarm" | "firm";
/** In the order in which they are drawn. */
export interface Stroke {
  shape: string; // the ink, as the outline of a filled SVG path
  spine: string; // the way the pen went
  points: Point[]; // some of that way
  ms: number; // how long the hand takes
}

const [THIN, THICK] = [4, 8]; // pixels on a screen of 1280 x 800
export const EDGE_WIDTH = 1.5;
const [QUICK, SLOW] = [150, 350]; // milliseconds

const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

/** A soft curve through all of these points. press: 0 for a light hand, 1 for all its weight. */
const draw = (through: Point[], random: () => number, press = 0, hurried = false): Stroke => {
  const line: Point[] = [];
  through.slice(1).forEach((to, n) => {
    const [before, from, after] = [through[Math.max(n - 1, 0)], through[n], through[n + 2] ?? to];
    const steps = Math.max(3, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 5));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const at = (k: 0 | 1) => 0.5 * (2 * from[k] + (to[k] - before[k]) * t
        + (2 * before[k] - 5 * from[k] + 4 * to[k] - after[k]) * t * t + (3 * from[k] - before[k] - 3 * to[k] + after[k]) * t ** 3);
      line.push([at(0), at(1)]);
    }
  });
  line.push(through[through.length - 1]);
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const all = lengths[lengths.length - 1] || 1, phase = random() * 2 * Math.PI;
  const text = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const [left, right]: [Point[], Point[]] = [[], []];
  const around = (i: number, angle: number, half: number): Point => [line[i][0] + Math.cos(angle) * half, line[i][1] + Math.sin(angle) * half];
  const sides = line.map((_, i) => {
    const [a, b] = [line[Math.max(i - 1, 0)], line[Math.min(i + 1, line.length - 1)]];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    // The tip is a little slanted, the hand presses unevenly, and it lifts towards the end.
    const weight = 0.5 * Math.abs(Math.sin(angle + 0.6)) + 0.5 * (0.5 + 0.5 * Math.sin(lengths[i] / 50 + phase));
    const lift = Math.min(1, 0.4 + lengths[i] / 25, (all - lengths[i]) / Math.min(60, all / 2));
    const half = (THIN + (THICK - THIN) * (press + (1 - press) * weight) * lift) / 2;
    left.push(around(i, angle + Math.PI / 2, half));
    right.push(around(i, angle - Math.PI / 2, half));
    return { angle, half };
  });
  const cap = (i: number, turn: number) => [1, 2, 3].map((n) => around(i, sides[i].angle + turn - n * Math.PI / 4, sides[i].half));
  const shape = [...left, ...cap(line.length - 1, Math.PI / 2), ...right.reverse(), ...cap(0, -Math.PI / 2)];
  return {
    shape: `M${shape.map(text).join("L")}Z`, spine: `M${line.map(text).join("L")}`,
    points: line.filter((_, i) => i % 6 === 0),
    ms: hurried ? QUICK : Math.round(Math.min(SLOW, Math.max(QUICK, all * 0.6))),
  };
};

const TURN: Record<"up" | "down" | "left" | "right", (x: number, y: number) => Point> = {
  up: (x, y) => [x, y], down: (x, y) => [x, 1 - y], left: (x, y) => [y, x], right: (x, y) => [1 - y, x],
};

interface Sketch {
  kind: Kind; width: number; height: number; // in pixels
  seed: number;
  points?: Point[]; // in the same pixels, for a drag or a route
  mood?: Mood;
  above?: boolean; // whether there is room above the thing
}

/** What to draw for a mark of this size. Lines around or under a thing run just outside of it. */
export const sketch = ({ kind, width, height, seed, points = [], mood, above = true }: Sketch): Stroke[] => {
  const random = randomFrom(seed);
  const jitter = (most: number) => (random() * 2 - 1) * most;
  const press = mood === "firm" ? 1 : 0;
  const pen = (through: Point[], more = press) => draw(through, random, more, mood === "alarm");
  const strokes: Stroke[] = [];
  /** The two short lines at the end of an arrow, drawn from its tip. */
  const head = (from: Point, tip: Point, size: number) => {
    const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0]) + Math.PI;
    for (const side of [0.55, -0.55])
      strokes.push(draw([tip, [tip[0] + size * Math.cos(angle + side + jitter(0.08)), tip[1] + size * Math.sin(angle + side + jitter(0.08))]], random, 0.6, true));
  };

  if (kind === "circle" || kind === "box") {
    // Once around and a bit further: the line begins outside, comes back inside, and its end flicks out across the
    // beginning. A box is the same gesture, pressed closer to the corners. Delight goes around twice, in one go.
    const more = kind === "circle" ? 0.6 : 0.4; // of a turn after the last, in radians
    const rounds = mood === "delight" ? 2 : 1;
    const [rx, ry] = [width / 2 + 10, height / 2 + 10];
    const power = kind === "circle" ? 1 : 0.42;
    const wander = Math.min(7, 2 + Math.min(width, height) * 0.035);
    const full = 2 * Math.PI * rounds;
    const [start, a, b] = [-2.15 + jitter(0.25), random() * 6.28, random() * 6.28];
    const steps = 30 * rounds;
    strokes.push(pen(Array.from({ length: steps + 1 }, (_, i): Point => {
      const t = (full + more) * i / steps, angle = start + t;
      const out = 5 * Math.max(0, 1 - t / 1.2) + (kind === "circle" ? 17 : 13) * Math.max(0, (t - full) / more)
        + wander * (0.6 * Math.sin(2 * angle + a) + 0.4 * Math.sin(3 * angle + b))
        + (rounds > 1 ? 9 * t / full + 4 * Math.sin(1.5 * t + a) : 0);
      const [c, d] = [Math.cos(angle), Math.sin(angle)];
      return [width / 2 + (rx + out) * Math.sign(c) * Math.abs(c) ** power, height / 2 + (ry + out) * Math.sign(d) * Math.abs(d) ** power];
    })));
  } else if (kind === "underline") {
    const [from, to] = [-4, width + 8];
    if (width < 100) { // small things often stand close together, so the line stays flat
      strokes.push(pen([[from, height + 8], [width * (0.35 + jitter(0.1)), height + 12], [width * 0.7, height + 9 + jitter(2)], [to, height + 6]]));
    } else {
      // A quick line with a loop or two on the way.
      const loops = width > 170 ? 2 : 1, size = 14, pace = 5;
      const base = height + 2 * size + 6;
      const begin = from + (to - from) * (0.42 + jitter(0.06)) - pace * Math.PI * loops;
      const loop = Array.from({ length: loops * 10 + 1 }, (_, i): Point => {
        const angle = i / 10 * 2 * Math.PI, high = size * (i > 10 ? 1.15 : 1);
        return [begin + pace * angle + size * Math.sin(angle), base - high * (1 - Math.cos(angle))];
      });
      const end = loop[loop.length - 1][0];
      strokes.push(pen([[from, base - 5], [(from + begin) / 2, base + 1 + jitter(1.5)], ...loop, [(end + to) / 2, base + 2 + jitter(1.5)], [to, base - 9]]));
    }
  } else if (kind === "cross") {
    const near = (x: number, y: number): Point => [(x + jitter(0.05)) * width, (y + jitter(0.05)) * height];
    strokes.push(pen([near(0.1, 0.12), near(0.56, 0.5), near(0.92, 0.9)]), pen([near(0.94, 0.06), near(0.46, 0.46), near(0.06, 0.94)]));
  } else if (kind === "drag") {
    // In an arc, as a hand would carry it, from beside the one thing to beside the other.
    const [a, b] = [points[0], points[points.length - 1]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]], length = Math.hypot(dx, dy) || 1;
    const bow = length * 0.15 * (dx >= 0 ? 1 : -1); // upwards, where the way is level
    const on = (t: number): Point => {
      const arc = 4 * t * (1 - t) * bow;
      return [a[0] + dx * t + arc * dy / length, a[1] + dy * t - arc * dx / length];
    };
    const gap = Math.min(0.2, 45 / length);
    const way = [0, 0.25, 0.5, 0.75, 1].map((t, i): Point => {
      const [x, y] = on(gap + (1 - 2 * gap) * t);
      return i % 4 ? [x + jitter(3), y + jitter(3)] : [x, y];
    });
    strokes.push(pen(way));
    head(on(1 - gap - 0.12), way[4], Math.min(30, 12 + length * 0.08));
  } else if (kind === "route") {
    const way = points.map(([x, y], i): Point => i && i < points.length - 1 ? [x + jitter(3), y + jitter(3)] : [x, y]);
    strokes.push(pen(way));
    const [before, tip] = way.slice(-2);
    head(before, tip, 28);
  } else {
    const at = (x: number, y: number): Point => {
      const [u, v] = TURN[kind](x + jitter(0.03), y + jitter(0.02));
      return [u * width, v * height];
    };
    const tip = at(0.5, 0.05), bend = 0.1 * (random() < 0.5 ? -1 : 1);
    strokes.push(pen([at(0.5 - bend, 0.96), at(0.5 + bend * 0.8, 0.62), at(0.5 + bend * 0.5, 0.32), tip], 0.7),
      pen([tip, at(0.3, 0.25), at(0.06, 0.42)], 0.7), pen([tip, at(0.7, 0.24), at(0.94, 0.4)], 0.7));
  }

  if (mood === "alarm" && kind !== "drag" && kind !== "route") {
    // Three hurried strokes above the thing, or below it at the upper edge of the screen.
    const [from, far, way] = above ? [-24, 30, -1] : [height + 24, 30, 1];
    for (const side of [-1, 0, 1]) {
      const long = far + (side ? 0 : 8) + jitter(4), x = width / 2 + side * 26 + jitter(2);
      strokes.push(draw([[x + side * long * 0.45, from + way * long], [x, from]], random, 1, true));
    }
  }
  return strokes;
};
