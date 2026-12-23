import { NumberProperty } from "scenerystack/axon";
import type { Node } from "scenerystack/scenery";
import { describe, expect, it } from "vitest";
import { ACCELERATION_WINDOW, VELOCITY_WINDOW } from "../../src/BackwardAccelerationConstants.js";
import { Experiment } from "../../src/common/model/Experiment.js";
import { Sign } from "../../src/common/model/motionAnalysis.js";
import { PredictionNotebook } from "../../src/common/model/PredictionNotebook.js";
import { RunLibrary } from "../../src/common/model/RunLibrary.js";
import { SignTableNode } from "../../src/common/view/SignTableNode.js";

function setUp() {
  const runs = new RunLibrary({
    velocityWindowProperty: new NumberProperty(VELOCITY_WINDOW),
    accelerationWindowProperty: new NumberProperty(ACCELERATION_WINDOW),
  });
  const notebook = new PredictionNotebook();
  const node = new SignTableNode(notebook, runs, 206);
  runs.experimentProperty.value = Experiment.C;
  return { runs, notebook, node };
}

const nameOf = (node: Node | undefined) => node?.accessibleName;

describe("SignTableNode", () => {
  it("puts the result of the check in each answered cell's accessible name", () => {
    const { runs, notebook, node } = setUp();
    const table = notebook.signTableFor(Experiment.C);
    const early = table.velocityCells[0];
    const late = table.velocityCells[2];
    if (!(early && late)) {
      throw new Error("expected three velocity cells");
    }
    early.value = Sign.POSITIVE;
    late.value = Sign.NEGATIVE;
    table.checkProperty.value = true;
    expect(nameOf(node.focusOrder[0])).toBe("Velocity, Early: positive"); // no run yet

    for (let i = 0; i < 40; i++) {
      const t = i * 0.02;
      runs.currentTrace.addSample(t, 0.8 * t - 0.5 * t * t);
    }
    runs.flush();
    expect(nameOf(node.focusOrder[0])).toBe("Velocity, Early: positive, correct");
    expect(nameOf(node.focusOrder[1])).toBe("Velocity, Middle: unanswered");
    expect(nameOf(node.focusOrder[2])).toBe("Velocity, Late: negative, incorrect");

    table.checkProperty.value = false;
    expect(nameOf(node.focusOrder[2])).toBe("Velocity, Late: negative");
  });
});
