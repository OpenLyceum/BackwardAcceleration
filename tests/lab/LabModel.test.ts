import { NumberProperty } from "scenerystack/axon";
import { describe, expect, it } from "vitest";
import {
  ACCELERATION_WINDOW,
  GRAVITY,
  TRACK_LENGTH,
  VELOCITY_WINDOW,
} from "../../src/BackwardAccelerationConstants.js";
import { Experiment, type ExperimentValue } from "../../src/common/model/Experiment.js";
import { lacksTurningPoint, phaseSigns, Sign } from "../../src/common/model/motionAnalysis.js";
import { PredictionNotebook } from "../../src/common/model/PredictionNotebook.js";
import { LabModel, MIN_CART_POSITION, RunEnd, RunState } from "../../src/lab/model/LabModel.js";

function createModel() {
  return new LabModel(new PredictionNotebook(), {
    velocityWindowProperty: new NumberProperty(VELOCITY_WINDOW),
    accelerationWindowProperty: new NumberProperty(ACCELERATION_WINDOW),
  });
}

/** Runs one experiment to the end in 1/60 s frames. */
function run(model: LabModel, experiment: ExperimentValue) {
  model.runs.experimentProperty.value = experiment;
  model.go();
  for (let i = 0; i < 60 * 25 && model.runStateProperty.value === RunState.RUNNING; i++) {
    model.step(1 / 60);
  }
  return model.runs.traceFor(experiment).trimmedSeries;
}

const middle = (values: readonly number[]) =>
  values.slice(Math.floor(values.length * 0.2), Math.floor(values.length * 0.8));

describe("LabModel", () => {
  it("A: released from rest, v rises steadily and a is constant ≈ g·h/L", () => {
    const model = createModel();
    const series = run(model, Experiment.A);
    expect(model.runEndProperty.value).toBe(RunEnd.BUMPER);
    expect(series.times.length).toBeGreaterThan(50);
    const expected = (GRAVITY * 0.04) / TRACK_LENGTH - 0.004 * GRAVITY;
    for (const a of middle(series.accelerations)) {
      expect(a).toBeCloseTo(expected, 1);
    }
  });

  it("B accelerates about twice as hard as A", () => {
    const model = createModel();
    const a = middle(run(model, Experiment.A).accelerations);
    const b = middle(run(model, Experiment.B).accelerations);
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(mean(b) / mean(a)).toBeGreaterThan(1.8);
    expect(mean(b) / mean(a)).toBeLessThan(2.4);
  });

  it("C and D: the braked cart's acceleration opposes its velocity", () => {
    const model = createModel();
    const c = run(model, Experiment.C);
    expect(model.runEndProperty.value).toBe(RunEnd.REST);
    // In every phase: the run ends when the cart stops, not after it has stood still.
    expect(phaseSigns(c.velocities, c.accelerations, false)).toEqual({
      velocity: [Sign.POSITIVE, Sign.POSITIVE, Sign.POSITIVE],
      acceleration: [Sign.NEGATIVE, Sign.NEGATIVE, Sign.NEGATIVE],
    });
    const d = run(model, Experiment.D);
    expect(phaseSigns(d.velocities, d.accelerations, false)).toEqual({
      velocity: [Sign.NEGATIVE, Sign.NEGATIVE, Sign.NEGATIVE],
      acceleration: [Sign.POSITIVE, Sign.POSITIVE, Sign.POSITIVE],
    });
  });

  it("a constant acceleration reads the same at both ends of the run", () => {
    const model = createModel();
    for (const experiment of [Experiment.A, Experiment.B, Experiment.C]) {
      const { accelerations } = run(model, experiment);
      const inner = middle(accelerations);
      const expected = inner.reduce((sum, a) => sum + a, 0) / inner.length;
      const meanOf = (values: readonly number[]) => values.reduce((sum, a) => sum + a, 0) / values.length;
      expect(Math.abs(meanOf(accelerations.slice(0, 6)) / expected - 1)).toBeLessThan(0.05);
      expect(Math.abs(meanOf(accelerations.slice(-6)) / expected - 1)).toBeLessThan(0.05);
    }
  });

  it("a cart released at the far left of a level track just stands there", () => {
    const model = createModel();
    model.inclineHeightProperty.value = 0;
    model.startPositionProperty.value = MIN_CART_POSITION;
    model.go();
    for (let i = 0; i < 60 && model.runStateProperty.value === RunState.RUNNING; i++) {
      model.step(1 / 60);
    }
    expect(model.runEndProperty.value).toBe(RunEnd.REST);
    expect(model.runs.currentTrace.length).toBeGreaterThan(10);
  });

  it("E pushed too hard reaches the end of the track without turning", () => {
    const model = createModel();
    model.runs.experimentProperty.value = Experiment.E;
    model.pushSpeedProperty.value = 1;
    model.go();
    for (let i = 0; i < 60 * 5 && model.runStateProperty.value === RunState.RUNNING; i++) {
      model.step(1 / 60);
    }
    expect(model.runEndProperty.value).toBe(RunEnd.CAUGHT);
    const { velocities, accelerations } = model.runs.currentTrace.trimmedSeries;
    expect(lacksTurningPoint(velocities, accelerations, true)).toBe(true);
  });

  it("E: a is negative throughout, even while the cart speeds up on the way down", () => {
    const model = createModel();
    const series = run(model, Experiment.E);
    expect(model.runEndProperty.value).toBe(RunEnd.BUMPER);
    expect(phaseSigns(series.velocities, series.accelerations, true)).toEqual({
      velocity: [Sign.POSITIVE, Sign.ZERO, Sign.NEGATIVE],
      acceleration: [Sign.NEGATIVE, Sign.NEGATIVE, Sign.NEGATIVE],
    });
  });

  it("keeps the last run of each experiment and resets cleanly", () => {
    const model = createModel();
    run(model, Experiment.A);
    run(model, Experiment.B);
    expect(model.runs.traceFor(Experiment.A).isEmpty).toBe(false);
    expect(model.runs.traceFor(Experiment.B).isEmpty).toBe(false);
    model.reset();
    expect(model.runs.traceFor(Experiment.A).isEmpty).toBe(true);
    expect(model.runStateProperty.value).toBe(RunState.READY);
    expect(model.inclineHeightProperty.value).toBe(0.04);
  });
});
