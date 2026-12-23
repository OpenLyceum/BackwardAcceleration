import { ACQUISITION_UNITS } from "../../BackwardAccelerationConstants.js";
/**
 * SmartCartModel.ts
 *
 * The Smart Cart screen: one real PASCO Smart Cart (ME-1240) streaming its encoder
 * position over Web Bluetooth at 50 Hz. The student picks which experiment the run
 * is, presses Record, does the experiment, and presses Stop. Recording zeroes the
 * cart where it stands, like Capstone's default.
 *
 * When the run stops, the recording is trimmed automatically to "after the hand
 * lets go, before the cart is caught" (see motionAnalysis.ts), which is the part the
 * handout asks students to graph. The trim can be widened to the whole recording
 * and its ends dragged on the graph.
 */

import { BooleanProperty, DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import type { TModel } from "scenerystack/joist";
import { MAX_RUN_TIME } from "../../BackwardAccelerationConstants.js";
import BackwardAccelerationNamespace from "../../BackwardAccelerationNamespace.js";
import { EXPERIMENT_PRESETS, Experiment, type ExperimentValue } from "../../common/model/Experiment.js";
import type { PredictionNotebook } from "../../common/model/PredictionNotebook.js";
import { RunLibrary } from "../../common/model/RunLibrary.js";
import type { SmoothingWindows } from "../../common/model/Trace.js";
import backwardAccelerationQueryParameters from "../../preferences/backwardAccelerationQueryParameters.js";
import { BluetoothSmartCart, preloadPascoBle } from "./BluetoothSmartCart.js";
import { type ChannelSample, type Clock, ConnectionState, SmartCartChannel } from "./SmartCartChannel.js";
import type { TSmartCartDevice } from "./SmartCartDevice.js";

export type SmartCartModelOptions = {
  /** Builds the device; defaults to Web Bluetooth. Tests pass a fake. */
  readonly createDevice?: () => TSmartCartDevice;
  readonly clock?: Clock;
};

export class SmartCartModel implements TModel {
  public readonly notebook: PredictionNotebook;
  public readonly runs: RunLibrary;
  public readonly cart: SmartCartChannel;

  private readonly isRecordingWritable = new BooleanProperty(false);
  public readonly isRecordingProperty: TReadOnlyProperty<boolean> = this.isRecordingWritable;
  public readonly canRecordProperty: TReadOnlyProperty<boolean>;

  /** True when release and catch could not be found in the selected experiment's run (the cart never moved). */
  public readonly trimFailedProperty = new BooleanProperty(false);
  /** True when Bluetooth packets were lost during the selected experiment's run. */
  public readonly dataLostProperty = new BooleanProperty(false);

  // Behind the two flags above, which follow the selected experiment.
  private readonly trimFailures = new Set<ExperimentValue>();
  private readonly dataLosses = new Set<ExperimentValue>();

  private readonly clock: Clock;
  private startTimeMs = 0;
  /** The experiment being recorded: fixed at Record, even if another one is then selected. */
  private recordedExperiment: ExperimentValue = Experiment.A;
  private missedPacketsAtStart = 0;

  public constructor(notebook: PredictionNotebook, smoothing: SmoothingWindows, options?: SmartCartModelOptions) {
    this.notebook = notebook;
    this.runs = new RunLibrary(smoothing);
    this.clock = options?.clock ?? (() => performance.now());
    const createDevice = options?.createDevice ?? (() => new BluetoothSmartCart());
    if (options?.createDevice === undefined && typeof window !== "undefined" && "bluetooth" in navigator) {
      preloadPascoBle().catch(() => undefined);
    }

    this.cart = new SmartCartChannel(
      createDevice(),
      this.clock,
      undefined,
      backwardAccelerationQueryParameters.smartCartPeriod,
    );
    this.cart.sampleListener = (sample) => this.onSample(sample);

    this.canRecordProperty = new DerivedProperty(
      [this.cart.connectionStateProperty],
      (state) => state === ConnectionState.CONNECTED,
    );
    this.canRecordProperty.lazyLink((canRecord) => {
      if (!canRecord) {
        this.stop();
      }
    });

    // Switching experiment mid-recording ends the run on the experiment it began with.
    this.runs.experimentProperty.lazyLink(() => {
      this.stop();
      this.updateFlags();
      // The experiment's default axis can be shorter than its whole recording.
      if (this.runs.showFullRecordingProperty.value) {
        this.runs.fitTimeToRun();
      }
    });

    // The whole recording is longer than the trimmed run, and its markers must be on the axis.
    this.runs.showFullRecordingProperty.lazyLink(() => {
      if (!this.isRecordingWritable.value) {
        this.runs.fitTimeToRun();
      }
    });
  }

  private updateFlags(): void {
    const experiment = this.runs.experimentProperty.value;
    this.trimFailedProperty.value = this.trimFailures.has(experiment);
    this.dataLostProperty.value = this.dataLosses.has(experiment);
  }

  /** Trims one experiment's recording to release → catch, noting whether that worked. */
  private trim(experiment: ExperimentValue): void {
    if (this.runs.traceFor(experiment).autoTrim(EXPERIMENT_PRESETS[experiment])) {
      this.trimFailures.delete(experiment);
    } else {
      this.trimFailures.add(experiment);
    }
    this.updateFlags();
  }

  /** Erases the current experiment's run and what was noted about it. */
  private clearCurrentRun(): void {
    const experiment = this.runs.experimentProperty.value;
    this.runs.currentTrace.clear();
    this.trimFailures.delete(experiment);
    this.dataLosses.delete(experiment);
    this.updateFlags();
  }

  private onSample(sample: ChannelSample): void {
    if (!this.isRecordingWritable.value) {
      return;
    }
    const time = (sample.timeMs - this.startTimeMs) / ACQUISITION_UNITS.MILLISECONDS_PER_SECOND;
    if (time < 0) {
      return;
    }
    if (time > MAX_RUN_TIME) {
      this.stop();
      return;
    }
    if (this.cart.missedPackets > this.missedPacketsAtStart) {
      this.dataLosses.add(this.recordedExperiment);
      this.updateFlags();
    }
    this.runs.traceFor(this.recordedExperiment).addSample(time, sample.position);
  }

  /** Starts a new run of the current experiment, replacing its last one. */
  public record(): void {
    if (!this.canRecordProperty.value || this.isRecordingWritable.value) {
      return;
    }
    this.clearCurrentRun();
    this.recordedExperiment = this.runs.experimentProperty.value;
    this.missedPacketsAtStart = this.cart.missedPackets;
    this.cart.zero();
    this.startTimeMs = this.clock();
    this.isRecordingWritable.value = true;
  }

  /** Ends the run and trims it to release → catch. */
  public stop(): void {
    if (!this.isRecordingWritable.value) {
      return;
    }
    this.isRecordingWritable.value = false;
    this.trim(this.recordedExperiment);
    // After a switch the axis belongs to the newly selected experiment.
    if (this.recordedExperiment === this.runs.experimentProperty.value) {
      this.runs.fitTimeToRun();
    }
  }

  /** Re-runs the automatic trim on the current experiment's recording. */
  public autoTrim(): void {
    this.trim(this.runs.experimentProperty.value);
  }

  /** Erases the current experiment's run. */
  public clear(): void {
    this.isRecordingWritable.value = false;
    this.clearCurrentRun();
  }

  public step(_dt: number): void {
    this.runs.flush();
  }

  public reset(): void {
    this.isRecordingWritable.value = false;
    this.trimFailures.clear();
    this.dataLosses.clear();
    this.updateFlags();
    this.runs.reset();
    this.cart.reset();
  }

  public dispose(): void {
    this.cart.dispose();
    this.runs.dispose();
  }
}

BackwardAccelerationNamespace.register("SmartCartModel", SmartCartModel);
