import { roundSymmetric } from "scenerystack/dot";

/**
 * kinematics.ts
 *
 * Numerical derivatives of sampled motion, as pure functions. Velocity and
 * acceleration are both centred least-squares slopes over a sliding window — the
 * same kind of smoothing PASCO Capstone applies — so the virtual cart and a real
 * Smart Cart produce the same kind of trace. Adapted from CartCollisions
 * `src/common/model/fitMath.ts`.
 *
 * Acceleration comes from differentiating the encoder position twice, never from
 * the Smart Cart's accelerometer: an accelerometer at rest on an incline reads
 * g·sinθ, which is not the kinematic acceleration the lab asks about.
 */

/** Least-squares slope of `values` against `times` over the window [start, end). */
function slopeOver(times: readonly number[], values: readonly number[], start: number, end: number): number {
  const n = end - start;
  let sumT = 0;
  let sumV = 0;
  for (let i = start; i < end; i++) {
    sumT += times[i] as number;
    sumV += values[i] as number;
  }
  const meanT = sumT / n;
  const meanV = sumV / n;
  let numerator = 0;
  let denominator = 0;
  for (let i = start; i < end; i++) {
    const dt = (times[i] as number) - meanT;
    numerator += dt * ((values[i] as number) - meanV);
    denominator += dt * dt;
  }
  return denominator === 0 ? 0 : numerator / denominator;
}

/**
 * Slope at time `at` of the least-squares parabola through the window [start, end).
 * A line's slope belongs to the middle of the window, so where the window is not centred
 * on the sample it would make a constant acceleration read low at the ends of a run.
 */
function parabolaSlopeAt(
  times: readonly number[],
  values: readonly number[],
  start: number,
  end: number,
  at: number,
): number {
  const n = end - start;
  const meanT = times.slice(start, end).reduce((sum, t) => sum + t, 0) / n;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  for (let i = start; i < end; i++) {
    const u = (times[i] as number) - meanT;
    s2 += u * u;
    s3 += u * u * u;
    s4 += u * u * u * u;
  }
  // Fit b·u + c·(u² − mean u²); both terms have zero mean, so the constant drops out.
  const meanSquare = s2 / n;
  let uv = 0;
  let wv = 0;
  for (let i = start; i < end; i++) {
    const u = (times[i] as number) - meanT;
    uv += u * (values[i] as number);
    wv += (u * u - meanSquare) * (values[i] as number);
  }
  const sww = s4 - s2 * meanSquare;
  const determinant = s2 * sww - s3 * s3;
  // Fewer than three distinct times: only a line can be fitted.
  if (n < 3 || determinant <= Number.EPSILON * s2 * s4) {
    return slopeOver(times, values, start, end);
  }
  const b = (uv * sww - wv * s3) / determinant;
  const c = (wv * s2 - uv * s3) / determinant;
  return b + 2 * c * (at - meanT);
}

/**
 * Derivative of `values` with respect to `times` at every sample: the slope of a
 * least-squares line through the `windowSize` samples centred on it (the window
 * slides inward at both ends so it never runs off the data).
 *
 * With `parabolicEnds`, the slope where the window is off centre is read off a
 * least-squares parabola instead. Velocity needs it: position is curved, so a line there
 * gives the velocity of another instant. Acceleration does better without: velocity is
 * nearly straight, and a parabola would only amplify the encoder's noise.
 */
export function differentiate(
  times: readonly number[],
  values: readonly number[],
  windowSize: number,
  parabolicEnds = false,
): number[] {
  const n = Math.min(times.length, values.length);
  if (n < 2) {
    return new Array<number>(n).fill(0);
  }
  const width = Math.max(2, Math.min(windowSize, n));
  const half = Math.floor(width / 2);
  const result = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const start = Math.min(Math.max(i - half, 0), n - width);
    const end = start + width;
    const isCentred = i - start === end - 1 - i;
    result[i] =
      parabolicEnds && !isCentred
        ? parabolaSlopeAt(times, values, start, end, times[i] as number)
        : slopeOver(times, values, start, end);
  }
  return result;
}

/** Rounds `position` to the nearest whole encoder count of size `resolution`. */
export function quantize(position: number, resolution: number): number {
  return roundSymmetric(position / resolution) * resolution;
}

/** Median of a non-empty list (NaN when empty). */
export function median(values: readonly number[]): number {
  if (values.length === 0) {
    return Number.NaN;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}
