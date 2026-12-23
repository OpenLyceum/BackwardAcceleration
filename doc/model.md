# Backward Acceleration — Model

The cart can speed up while its acceleration is negative. The [implementation notes](implementation-notes.md)
explain how predictions and measurements meet on the graphs.

## Overview

On **Lab**, students set up a virtual track, draw individual and group predictions
for velocity and acceleration, then compare them with a run. **Smart Cart** uses
one real PASCO ME-1240 over Bluetooth. It shares the sketches and sign predictions
with Lab but keeps separate measurements. Both screens retain the latest run of
each experiment.

## Five experiments

The table gives the initial settings and calculated accelerations **while moving**
in the cart's arrow direction coordinate system. Lab opens on A.

| Experiment | Launch and track | Velocity | Approximate acceleration (m/s²) |
|---|---|---|---|
| A | Release, 4 cm rise, +x downhill | Increases from zero | +0.288 |
| B | Release, 8 cm rise, +x downhill | Increases faster | +0.615 |
| C | Level, brake, push at +0.8 m/s | Falls to zero | −1.02 |
| D | Level, brake, push at −0.8 m/s | Rises to zero | +1.02 |
| E | 4 cm rise, +x uphill, push at +0.7 m/s | Positive, zero at the peak, then negative | −0.366 uphill, −0.288 downhill |

In E the slope of velocity stays negative through the turn. Friction reverses,
so the slope changes slightly. On the return trip the cart gains speed as its
velocity becomes more negative. In C and D the acceleration vanishes once the
brake holds the cart still.

## Virtual track

Let $s$ measure distance along the 1.2 m track from its left end, raised by
$h$ (0–10 cm). With $u=ds/dt$, $g=9.81$ m/s² and $\sin\theta=h/L$, the
acceleration toward the right for a moving cart is

$$
a_s = g\sin\theta - \operatorname{sgn}(u)\,\mu g\cos\theta.
$$

Rolling resistance contributes 0.004 to $\mu$ and the tape brake adds 0.1.
At rest the cart stays put if $g\sin\theta\le\mu g\cos\theta$.
Otherwise it starts downhill. Each constant-acceleration segment advances by
$\Delta s=u\Delta t+\tfrac12 a_s\Delta t^2$, splitting at a stop to reassess friction.

The cart is 0.16 m long. Its centre starts at 0.15 m in A/B, 0.20 m in C
and 1.00 m in D/E. Students can move it and choose a push speed of 0.1–1.5 m/s.
The run begins when the hand lets go and ends at either track limit, on Catch,
after 0.4 s at rest or after 20 s. That wait is only the test for a stop: the run
shown and checked ends when the cart stopped.

## From encoder to graph

Lab rounds $x=\pm(s-s_0)$ to the nearest wheel count (0.09895 m / 816,
about 0.121 mm) every 20 ms. The sign follows the arrow. Smart Cart zeroes
position at Record and uses the same count scale. Change Sign reverses the
coordinate. Its default sampling period is also 20 ms.

Both graphs use least-squares slopes. Velocity uses five position samples
spanning 0.08 s at the default rate. Acceleration uses eleven velocity samples
spanning 0.20 s. Windows centre on the sample where possible, slide inward at
the ends and shrink for short records. Where the velocity window is off centre, the
slope at the sample comes from a least-squares parabola, so a constant acceleration stays level
to the ends of the run. Preferences offers 5, 11 or 21 samples
for acceleration. The track vectors show the instantaneous model quantities,
so near a stop they can differ from the graphs. The encoder measures motion
along the track even when gravity contributes to a stationary accelerometer reading.

## Finding release and catch

Smart Cart uses the full velocity trace to suggest a window when recording
stops. Motion starts above 0.03 m/s. For A/B the start moves back through
preceding speeds above 0.01 m/s. For C–E the algorithm selects the first
speed peak followed by a drop greater than 0.02 m/s, or the highest speed
if there is no such drop.

A speed below 0.03 m/s or a decrease in speed faster than 4 m/s² indicates
a possible catch. For abrupt braking the marker backs up toward the onset of
the slowdown. E first looks for motion in the opposite direction above
0.03 m/s so the turn does not end the run. Without a reversal it uses the
first rest or the last sample. Students can inspect the full recording and
move either marker. The trimmed plots restart time at zero and recompute
both slopes using only the retained positions.

## Checking the sign table

The check uses medians from the trimmed run, treating magnitudes up to
0.05 m/s and 0.08 m/s² as zero. A–D use thirds by sample count. E uses
the ascent, turn and descent, assigning zero velocity at the turn and
taking acceleration from the two samples bracketing the sign change.
The check needs at least nine samples and, for E, an interior turn. A run of E
that never turned gets a message saying so.

## Simplifications and assumptions

Friction coefficients are model choices. The hand push sets an initial
velocity and the bumper ends the run without a simulated rebound. The
automatic markers assume the selected experiment's motion. A weak push,
a missed packet or a second shove can change the inferred window. Smoothing
can blur a short event even with correctly placed markers.

## References

- PHY 127 Lab 02, *Backward Acceleration*, supplies the five setups and sign questions.
- [Experiment presets](../src/common/model/Experiment.ts) and [track and encoder constants](../src/BackwardAccelerationConstants.ts)
  specify the values used for the calculations above.
