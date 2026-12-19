# Backward Acceleration — implementation notes

## Layout

Entry point: `src/main.ts` imports `./brand.js` first (`main → brand → splash → assert → init`),
creates one shared `PredictionNotebook` and one `BackwardAccelerationPreferencesModel`,
registers `LabScreen` and `SmartCartScreen`, and wires Visual (Projector Mode, Interactive
Highlights), Simulation (`BackwardAccelerationPreferencesNode`), and Language (dynamic
locale) preferences. Theme, constants, namespace, and localized strings (English, Spanish,
French) live in `src/BackwardAccelerationColors.ts`, `src/BackwardAccelerationConstants.ts`,
`src/BackwardAccelerationNamespace.ts`, and `src/i18n/StringManager.ts`.

```
src/
  common/
    BackwardAccelerationButtonOptions.ts, BackwardAccelerationControlOptions.ts,
    BackwardAccelerationPanel.ts, BackwardAccelerationScreenIcons.ts
    model/  Experiment.ts, cartPhysics.ts, kinematics.ts, motionAnalysis.ts, Trace.ts,
            RunLibrary.ts, PredictionSketch.ts, SignTable.ts, PredictionNotebook.ts,
            GraphScales.ts
    view/   ExperimentPanel.ts, PredictionsPanel.ts, SignTableNode.ts,
            KinematicsGraphNode.ts, TrimMarkersLayer.ts, sketchDrawing.ts,
            graphZoom.ts, GraphArea.ts
  lab/
    LabScreen.ts
    model/  LabModel.ts
    view/   TrackNode.ts, LabSetupPanel.ts, createRunStatusProperty.ts,
            LabScreenSummaryContent.ts, LabKeyboardHelpContent.ts, LabScreenView.ts
  smart-cart/
    SmartCartScreen.ts
    model/  smartCartStream.ts, BluetoothSmartCart.ts, SmartCartDevice.ts,
            bluetoothSupport.ts, SmartCartChannel.ts, SmartCartModel.ts
    view/   SmartCartPanel.ts, RecordingPanel.ts, SmartCartScreenSummaryContent.ts,
            SmartCartKeyboardHelpContent.ts, SmartCartScreenView.ts
  preferences/
    BackwardAccelerationPreferencesModel.ts, BackwardAccelerationPreferencesNode.ts,
    backwardAccelerationQueryParameters.ts
```

## Shared state, preferences, and query parameters

`src/main.ts` builds one `PredictionNotebook` and passes it to both screens, so a
prediction drawn on the Lab screen is there to compare with the real cart. Each screen
has its own `RunLibrary` (the last run of each experiment, the trim view, the zoom).
`BackwardAccelerationPreferencesModel` exposes `velocityWindowProperty` and
`accelerationWindowProperty`, which both `Trace` instances observe (changing smoothing
re-derives every run). `BackwardAccelerationPreferencesNode` exposes light / medium / heavy
acceleration smoothing (`5 / 11 / 21` samples) in Preferences → Simulation.

Public startup query parameters (`src/preferences/backwardAccelerationQueryParameters.ts`):

- `velocityWindow` — odd integer in `3..41` (default `5`).
- `accelerationWindow` — odd integer in `3..41` (default `11`).
- `smartCartPeriod` — integer in `10..100` ms (default `20` ms, 50 Hz).
- `showDiagnostics` — custom boolean flag (`?showDiagnostics`, `?showDiagnostics=true`, or
  `?showDiagnostics=false`, default `false`) showing live Smart Cart stream statistics
  (counts, packets, missed packets, sample rate) under the Smart Cart status.

## One data path for both carts

Both screens produce the same thing: `Trace.addSample(t, x)` at 50 Hz, x along the
cart's +x in whole encoder counts. Everything downstream — derivatives, trimming,
graphs, sign checks — is shared. The virtual cart steps physics in ≤ 1 ms substeps and
never steps past the next 20 ms sample instant, so samples are exact positions.

`Trace` caches the full and trimmed series and marks itself changed; `RunLibrary.flush()`
(once per frame from `step`) emits `dataChangedEmitter` at most once per frame, and
`GraphArea` is the only listener that redraws graphs. Sketch changes, experiment
changes, layer visibility, and zoom also funnel into that one `refresh`.

## Graphs

`src/common/view/KinematicsGraphNode.ts` builds the bamboo `ChartTransform`,
`ChartRectangle`, grid and tick sets, `LinePlot` for the measured run and the other runs,
and two `Path`s for the sketch layers (dashed red individual, dotted purple group), and
delegates interactive concerns to three focused sibling modules:

- `src/common/view/TrimMarkersLayer.ts` — shaded regions outside release → catch plus
  draggable orange release and catch markers when viewing the full Smart Cart recording.
- `src/common/view/sketchDrawing.ts` — converts model-unit strokes into a kite `Shape` and
  installs the plot `DragListener` when Predictions → draw mode is not "Don't draw".
  Strokes are stored in model units and re-projected on every refresh so zooming keeps them
  in place.
- `src/common/view/graphZoom.ts` — binds per-quantity value zoom and shared time zoom to
  `ChartTransform`, grid lines, and tick sets. `GraphScales.fitPreset` picks ±2 m/s² for
  the braked experiments and ±1 m/s² otherwise whenever the experiment changes.

## Smart Cart link

Kept in sync with CartCollisions's `BluetoothSmartCart.ts` (adapted for a single cart).
`pasco-ble` handles discovery, connection, and command writes; `BluetoothSmartCart`
subclasses `PASCOBLEDevice` using its typed streaming members
(`_sensorManager.state.getChannels()`, `write()`, `_protocol.sendAck()`, and overriding
protected `_handleNotification()`) to start the cart's own periodic sampler with
`[0x01, period µs]` per sensor service and `[0x06, period ms × channels]` on service 0,
decoding count deltas via `PositionStreamDecoder` (`src/smart-cart/model/smartCartStream.ts`)
and acknowledging every 8 packets (`STREAM_ACK_INTERVAL`). One-shot reads must not be used:
they return no live encoder count. `pasco-ble` is loaded lazily (`preloadPascoBle`) the
first time the Smart Cart screen's model is built in a browser with Web Bluetooth.
`SmartCartChannel.connect()` never rejects; every outcome lands on its Properties for
`SmartCartPanel` to display, along with stream diagnostics when `showDiagnostics` is on.

## Accessibility

- Every control and interactive graphic has an `accessibleName` from `a11y.common.controls`
  (localized in `strings_en.json`, `strings_es.json`, and `strings_fr.json`).
- Per-screen summaries (`LabScreenSummaryContent` and `SmartCartScreenSummaryContent`)
  supply live `currentDetailsContent`; per-screen keyboard-help dialogs
  (`LabKeyboardHelpContent` and `SmartCartKeyboardHelpContent`) document cart/marker
  controls, sliders, time controls, and basic actions.
- Both screen views set `pdomOrder` on a child wrapper `Node` (never on `ScreenView`) with
  Reset All last.
- The cart (`TrackNode`) and release/catch trim markers (`TrimMarkersLayer`) use
  `RichDragListener` (arrow keys, Shift for fine steps). Freehand sketching
  (`sketchDrawing.ts`) is pointer-only; `SignTableNode` (cycle buttons announcing quantity,
  phase, and answer, plus "Check against the run") is its keyboard path.

## Disposal

- Models own `dispose()` methods releasing their Properties and listeners.
- `tests/memory-leak.test.ts` runs `describeDisposalLeaks` across `PredictionSketch`,
  `SignTable`, `PredictionNotebook`, `GraphScales`, `Trace`, `RunLibrary`,
  `BackwardAccelerationPreferencesModel`, `SmartCartModel`, and `SmartCartChannel`.

## Testing and tooling

Requires Node `>=26`, TypeScript 7, Biome, Knip, and dependency-cruiser.

- Model unit tests: `tests/common/cartPhysics.test.ts`, `tests/common/kinematics.test.ts`,
  `tests/common/motionAnalysis.test.ts`, `tests/lab/LabModel.test.ts`,
  `tests/smart-cart/smartCartStream.test.ts`, `tests/smart-cart/SmartCartChannel.test.ts`,
  `tests/smart-cart/SmartCartModel.test.ts`.
- Disposal, soak, and fuzz suites: `tests/memory-leak.test.ts`,
  `tests/soak/headless.soak.ts`, `tests/soak/browser.spec.ts` (including Reset-All cycles),
  `tests/fuzz/fuzz.spec.ts`.
- Guard tests: `tests/architecture.node-test.ts`, `tests/biome-plugins.node-test.ts`.
