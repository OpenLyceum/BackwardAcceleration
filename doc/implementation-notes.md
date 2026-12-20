# Backward Acceleration — Implementation Notes

See the [model](model.md) for the sign convention and the release and catch rules.

## Architecture

`src/main.ts` gives Lab and Smart Cart one `PredictionNotebook` and shared
smoothing preferences. Each screen owns a `RunLibrary` with a `Trace` per
experiment, graph scales and the full-recording switch. Reset All in either
view clears the shared notebook as well as the current screen's model.

`LabModel` advances track coordinates, converts to the arrow frame and
quantizes at sample boundaries. `SmartCartModel` takes time and position
from `SmartCartChannel`. Both feed `Trace.addSample` in seconds and metres.
`GraphArea` coordinates the two `KinematicsGraphNode` plots and their overlays.

## Key design decisions

- `LabModel.advance` limits each step to 1 ms and stops exactly at the next
  20 ms sample boundary. `advanceCart` splits again at zero velocity so the
  brake cannot propel the cart backwards. Slow motion scales elapsed time
  by 0.25. A single step advances one sampling period.
- `Trace` caches full and trimmed series separately. Slicing the derivatives
  would leak the push and catch into the free motion. Slice positions first,
  subtract the first retained time, then differentiate twice. `SignTableNode`
  always checks the trimmed series, even while the full recording is visible.
- Sample arrivals, marker moves and smoothing invalidate the caches.
  `RunLibrary.flush()` lets each changed trace notify once per frame.
  Sketches stay in model coordinates so zooming can reproject them. The two
  plots share time zoom and have independent vertical scales. `GraphScales.fitPreset`
  allows extra headroom for the brake.

## Smart Cart acquisition

The local adapter follows the [Cart Collisions stream](https://github.com/OpenLyceum/CartCollisions/blob/main/doc/implementation-notes.md)
and loads [pasco-ble](https://www.npmjs.com/package/pasco-ble) lazily.
A one-shot read on the ME-1240 did not track wheel movement. Keep the
stream running while connected. Only position enters this lab's analysis.

Record clears the selected trace, zeroes the channel and anchors elapsed
time to the host clock. Samples dated before Record are discarded. A sample
past 20 s stops the run. Stop also attempts auto-trim and fits the time scale.
`PositionStreamDecoder` counts missed packets but cannot restore their
displacements or elapsed sample slots. Check `?showDiagnostics` for packet
loss when a slope looks wrong.

`smartCartPeriod` accepts integer milliseconds from 10 to 100 (default 20)
and affects only hardware. `velocityWindow` and `accelerationWindow` accept
odd sample counts from 3 to 41 (defaults 5 and 11). The preferences radio
group presents the nearest acceleration preset for a custom window.

## Accessibility

The track cart and full-recording markers use `RichDragListener` with arrow
keys and Shift for finer movement. Freehand sketching requires a pointer.
The sign-table buttons let keyboard users predict each quantity by phase
and check it against the run.

## Testing

`tests/lab/LabModel.test.ts` exercises all five sampled runs. The tests in
`tests/common/` separate friction and turning points from quantization,
derivative and trim errors. `tests/smart-cart/` covers signed deltas, packet
sequence wrap, zero and sign changes, and recording through auto-trim with a
fake cart. On a real cart, record a push up the incline, inspect the full
trace and verify that the suggested window includes the return trip.
