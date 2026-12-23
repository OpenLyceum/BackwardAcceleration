import { NumberProperty } from "scenerystack/axon";
import { describe, expect, it } from "vitest";
import { ACCELERATION_WINDOW, VELOCITY_WINDOW } from "../../src/BackwardAccelerationConstants.js";
import { Experiment } from "../../src/common/model/Experiment.js";
import { TIME_LEVELS } from "../../src/common/model/GraphScales.js";
import { PredictionNotebook } from "../../src/common/model/PredictionNotebook.js";
import type { SmartCartStreamSample } from "../../src/smart-cart/model/SmartCartDevice.js";
import { SmartCartModel } from "../../src/smart-cart/model/SmartCartModel.js";
import { FakeSmartCart } from "../helpers/FakeSmartCart.js";

/** A fake cart that streams, with an emit() the test drives. */
function streamingFake() {
  const device = new FakeSmartCart();
  const control: { emit: ((sample: SmartCartStreamSample) => void) | null } = { emit: null };
  Object.assign(device, {
    startStreaming: (_period: number, onSample: (sample: SmartCartStreamSample) => void) => {
      control.emit = onSample;
      return Promise.resolve();
    },
    stopStreaming: () => Promise.resolve(),
  });
  return { device, control };
}

/** A connected model on a hand-driven clock, with feed() to record a stretch of motion. */
async function connectedModel() {
  const { device, control } = streamingFake();
  let now = 0;
  const model = new SmartCartModel(
    new PredictionNotebook(),
    {
      velocityWindowProperty: new NumberProperty(VELOCITY_WINDOW),
      accelerationWindowProperty: new NumberProperty(ACCELERATION_WINDOW),
    },
    { createDevice: () => device, clock: () => now },
  );
  await model.cart.connect();
  /** Records at rest until `release`, then a = 0.3 m/s² for 2 s, then held, up to `duration`. */
  const feed = (release: number, duration: number) => {
    const start = now;
    for (let i = 0; i <= Math.round(duration / 0.02); i++) {
      const t = i * 0.02;
      const u = Math.min(Math.max(t - release, 0), 2);
      now = start + t * 1000;
      control.emit?.({ timeMs: now, position: 0.5 * 0.3 * u * u, force: Number.NaN });
    }
  };
  return { model, device, feed };
}

describe("SmartCartModel", () => {
  it("switching experiment while recording trims the run being recorded", async () => {
    const { model, feed } = await connectedModel();
    model.record();
    feed(1, 4);
    model.runs.experimentProperty.value = Experiment.B;
    expect(model.isRecordingProperty.value).toBe(false);
    const a = model.runs.traceFor(Experiment.A);
    expect(a.windowStartProperty.value).toBeGreaterThan(0.8);
    expect(a.windowEndProperty.value).toBeLessThan(3.2);
    expect(model.runs.traceFor(Experiment.B).isEmpty).toBe(true);
    expect(model.trimFailedProperty.value).toBe(false);
    model.dispose();
  });

  it("leaves another run's hand-set markers alone when a recording is interrupted", async () => {
    const { model, feed } = await connectedModel();
    model.record();
    feed(1, 4);
    model.stop();
    const a = model.runs.traceFor(Experiment.A);
    a.windowStartProperty.value = 1.5;
    a.windowEndProperty.value = 2;
    model.runs.experimentProperty.value = Experiment.B;
    model.record();
    feed(1, 4);
    model.runs.experimentProperty.value = Experiment.A;
    expect(a.windowStartProperty.value).toBe(1.5);
    expect(a.windowEndProperty.value).toBe(2);
    expect(model.runs.traceFor(Experiment.B).windowStartProperty.value).toBeGreaterThan(0.8);
    model.dispose();
  });

  it("reports a failed trim only for the experiment it happened in", async () => {
    const { model, feed } = await connectedModel();
    model.record();
    feed(10, 1); // never moves
    model.stop();
    expect(model.trimFailedProperty.value).toBe(true);
    model.runs.experimentProperty.value = Experiment.B;
    expect(model.trimFailedProperty.value).toBe(false);
    model.runs.experimentProperty.value = Experiment.A;
    expect(model.trimFailedProperty.value).toBe(true);
    model.dispose();
  });

  it("fits the time axis to the whole recording when it is shown", async () => {
    const { model, feed } = await connectedModel();
    const axisMax = () => TIME_LEVELS[model.runs.scales.timeLevelProperty.value]?.max ?? 0;
    model.record();
    feed(6, 9);
    model.stop();
    expect(axisMax()).toBeLessThan(5);
    model.runs.showFullRecordingProperty.value = true;
    expect(axisMax()).toBeGreaterThanOrEqual(9);
    model.runs.experimentProperty.value = Experiment.B;
    model.runs.experimentProperty.value = Experiment.A;
    expect(axisMax()).toBeGreaterThanOrEqual(9);
    model.runs.showFullRecordingProperty.value = false;
    expect(axisMax()).toBeLessThan(5);
    model.dispose();
  });

  it("flags a run in which packets were lost, but not the next one", async () => {
    const { model, device, feed } = await connectedModel();
    device.missedPackets = 3; // before recording: no matter
    model.record();
    feed(0.2, 1);
    expect(model.dataLostProperty.value).toBe(false);
    device.missedPackets = 5;
    feed(0.2, 1);
    model.stop();
    expect(model.dataLostProperty.value).toBe(true);
    model.record();
    feed(0.2, 1);
    expect(model.dataLostProperty.value).toBe(false);
    model.dispose();
  });

  it("records a run of the selected experiment and trims it to release → catch", async () => {
    const { device, control } = streamingFake();
    let now = 0;
    const model = new SmartCartModel(
      new PredictionNotebook(),
      {
        velocityWindowProperty: new NumberProperty(VELOCITY_WINDOW),
        accelerationWindowProperty: new NumberProperty(ACCELERATION_WINDOW),
      },
      { createDevice: () => device, clock: () => now },
    );
    await model.cart.connect();
    expect(model.canRecordProperty.value).toBe(true);

    model.runs.experimentProperty.value = Experiment.A;
    model.record();
    // 0.5 s at rest, then a = 0.3 m/s² for 2 s, then held still (caught).
    for (let i = 0; i <= 175; i++) {
      const t = i * 0.02;
      const u = Math.min(Math.max(t - 0.5, 0), 2);
      now = t * 1000;
      control.emit?.({ timeMs: now, position: 0.5 * 0.3 * u * u, force: Number.NaN });
    }
    model.stop();
    model.step(0);

    const trace = model.runs.traceFor(Experiment.A);
    expect(trace.length).toBe(176);
    expect(trace.windowStartProperty.value).toBeGreaterThan(0.3);
    expect(trace.windowEndProperty.value).toBeLessThan(2.7);
    const series = trace.trimmedSeries;
    expect(series.times[0]).toBe(0);
    const middle = series.accelerations.slice(15, -15);
    for (const a of middle) {
      expect(a).toBeCloseTo(0.3, 1);
    }
    expect(model.trimFailedProperty.value).toBe(false);

    model.clear();
    expect(trace.isEmpty).toBe(true);
    await model.cart.disconnect();
    expect(model.canRecordProperty.value).toBe(false);
    model.dispose();
  });
});
