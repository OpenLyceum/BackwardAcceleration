import { LAB_SCREEN_VIEW_SETTINGS } from "../../BackwardAccelerationConstants.js";
/**
 * LabScreenView.ts
 *
 * The Lab screen: a virtual Smart Cart on a track, laid out in three columns
 * above the bench.
 *
 *   left    experiment chooser and track set-up
 *   middle  predictions, sign table, and the run buttons with the clock
 *   right   v–t and a–t graphs
 *   bottom  the track and cart (true to scale), live readouts, Reset All
 */

import { DerivedProperty, EnumerationProperty, PatternStringProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { toFixed } from "scenerystack/dot";
import { type EmptySelfOptions, optionize } from "scenerystack/phet-core";
import { HBox, Node, Text, VBox } from "scenerystack/scenery";
import { PhetFont, ResetAllButton, TimeControlNode, TimeSpeed } from "scenerystack/scenery-phet";
import { ScreenView, type ScreenViewOptions } from "scenerystack/sim";
import { RectangularPushButton } from "scenerystack/sun";
import { Utterance } from "scenerystack/utterance-queue";
import BackwardAccelerationColors from "../../BackwardAccelerationColors.js";
import { CONTROL_PANEL_WIDTH, MIDDLE_COLUMN_WIDTH, SCREEN_VIEW_MARGIN } from "../../BackwardAccelerationConstants.js";
import {
  FLAT_PANEL_PUSH_BUTTON_OPTIONS,
  FLAT_PLAY_PAUSE_STEP_BUTTON_OPTIONS,
  FLAT_RESET_ALL_BUTTON_OPTIONS,
  LIGHT_SURFACE_TEXT_FILL,
  TIME_CONTROL_SPEED_RADIO_OPTIONS,
} from "../../common/BackwardAccelerationButtonOptions.js";
import { BackwardAccelerationPanel } from "../../common/BackwardAccelerationPanel.js";
import { LaunchMode } from "../../common/model/Experiment.js";
import { ExperimentPanel } from "../../common/view/ExperimentPanel.js";
import { GraphArea } from "../../common/view/GraphArea.js";
import { PredictionsPanel } from "../../common/view/PredictionsPanel.js";
import { SignTableNode } from "../../common/view/SignTableNode.js";
import { StringManager } from "../../i18n/StringManager.js";
import { type LabModel, RunState } from "../model/LabModel.js";
import { createRunStatusProperty } from "./createRunStatusProperty.js";
import { LabScreenSummaryContent } from "./LabScreenSummaryContent.js";
import { LabSetupPanel } from "./LabSetupPanel.js";
import { TrackNode } from "./TrackNode.js";

export type LabScreenViewOptions = ScreenViewOptions;

const COLUMN_SPACING: number = LAB_SCREEN_VIEW_SETTINGS.COLUMN_SPACING;
const BUTTON_FONT = new PhetFont({ size: LAB_SCREEN_VIEW_SETTINGS.BUTTON_FONT_SIZE, weight: "bold" });
const READOUT_FONT = new PhetFont(LAB_SCREEN_VIEW_SETTINGS.READOUT_FONT_SIZE);
const STATUS_FONT = new PhetFont(LAB_SCREEN_VIEW_SETTINGS.STATUS_FONT_SIZE);

export class LabScreenView extends ScreenView {
  public constructor(model: LabModel, providedOptions?: LabScreenViewOptions) {
    const options = optionize<LabScreenViewOptions, EmptySelfOptions, ScreenViewOptions>()(
      { screenSummaryContent: new LabScreenSummaryContent(model) },
      providedOptions,
    );
    super(options);

    const labels = StringManager.getInstance().getLabelStrings();
    const a11y = StringManager.getInstance().getA11yStrings().common.controls;
    const responses = StringManager.getInstance().getA11yStrings().common.responses;
    const bounds = this.layoutBounds;
    const top = bounds.minY + SCREEN_VIEW_MARGIN / 2;
    const left = bounds.minX + SCREEN_VIEW_MARGIN;

    // ComboBox lists must float above everything else.
    const listParent = new Node();

    // ── Left column ─────────────────────────────────────────────────────────────
    const experimentPanel = new ExperimentPanel(model.runs, listParent, CONTROL_PANEL_WIDTH);
    const setupPanel = new LabSetupPanel(model, CONTROL_PANEL_WIDTH);
    const leftColumn = new VBox({
      spacing: COLUMN_SPACING,
      align: "left",
      children: [experimentPanel, setupPanel],
      left,
      top,
    });

    // ── Right column: graphs ─────────────────────────────────────────────────────
    const graphArea = new GraphArea(model.runs, model.notebook);
    graphArea.right = bounds.maxX - SCREEN_VIEW_MARGIN / 2;
    graphArea.top = top;

    // ── Middle column ───────────────────────────────────────────────────────────
    const predictionsPanel = new PredictionsPanel(model.notebook, model.runs, MIDDLE_COLUMN_WIDTH);
    const signTable = new SignTableNode(model.notebook, model.runs, MIDDLE_COLUMN_WIDTH);

    const goLabelProperty = new DerivedProperty(
      [model.launchModeProperty, labels.releaseStringProperty, labels.letGoStringProperty],
      (mode, release, push) => (mode === LaunchMode.PUSH ? push : release),
    );
    const buttonText = (property: typeof labels.catchStringProperty, maxWidth: number) =>
      new Text(property, { font: BUTTON_FONT, fill: LIGHT_SURFACE_TEXT_FILL, maxWidth });
    const goButton = new RectangularPushButton({
      ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
      baseColor: BackwardAccelerationColors.measuredColorProperty,
      content: new Text(goLabelProperty, {
        font: BUTTON_FONT,
        fill: BackwardAccelerationColors.accentButtonTextColorProperty,
        maxWidth: LAB_SCREEN_VIEW_SETTINGS.GO_BUTTON_MAX_WIDTH,
      }),
      enabledProperty: new DerivedProperty([model.runStateProperty], (state) => state !== RunState.RUNNING),
      accessibleName: a11y.goStringProperty,
      accessibleContextResponse: responses.runStartedStringProperty,
      listener: () => model.go(),
    });
    const catchButton = new RectangularPushButton({
      ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
      content: buttonText(labels.catchStringProperty, LAB_SCREEN_VIEW_SETTINGS.CATCH_BUTTON_TEXT_MAX_WIDTH),
      enabledProperty: new DerivedProperty([model.runStateProperty], (state) => state === RunState.RUNNING),
      accessibleName: a11y.catchStringProperty,
      listener: () => model.stop(),
    });
    const returnButton = new RectangularPushButton({
      ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
      content: buttonText(labels.returnCartStringProperty, MIDDLE_COLUMN_WIDTH - 30),
      accessibleName: a11y.returnCartStringProperty,
      accessibleContextResponse: responses.cartReturnedStringProperty,
      listener: () => model.returnCart(),
    });

    // TimeControlNode speaks TimeSpeed; the model keeps a plain slow-motion flag.
    const timeSpeedProperty = new EnumerationProperty(TimeSpeed.NORMAL, {
      validValues: [TimeSpeed.NORMAL, TimeSpeed.SLOW],
    });
    timeSpeedProperty.link((speed) => {
      model.slowMotionProperty.value = speed === TimeSpeed.SLOW;
    });
    model.slowMotionProperty.link((slow) => {
      timeSpeedProperty.value = slow ? TimeSpeed.SLOW : TimeSpeed.NORMAL;
    });
    const timeControl = new TimeControlNode(model.isPlayingProperty, {
      timeSpeedProperty,
      timeSpeeds: [TimeSpeed.NORMAL, TimeSpeed.SLOW],
      ...TIME_CONTROL_SPEED_RADIO_OPTIONS,
      playPauseStepButtonOptions: {
        ...FLAT_PLAY_PAUSE_STEP_BUTTON_OPTIONS,
        stepForwardButtonOptions: {
          ...FLAT_PLAY_PAUSE_STEP_BUTTON_OPTIONS.stepForwardButtonOptions,
          listener: () => model.stepOnce(),
        },
      },
      scale: LAB_SCREEN_VIEW_SETTINGS.TIME_CONTROL_SCALE,
    });

    const readout = (
      pattern: typeof labels.timeReadoutPatternStringProperty,
      value: TReadOnlyProperty<number>,
      decimals: number,
    ) =>
      new Text(
        new PatternStringProperty(pattern, { value }, { maps: { value: (v: number) => toFixed(v, decimals) } }),
        {
          font: READOUT_FONT,
          fill: BackwardAccelerationColors.textColorProperty,
          maxWidth: LAB_SCREEN_VIEW_SETTINGS.READOUT_MAX_WIDTH,
        },
      );
    const readouts = new VBox({
      align: "left",
      spacing: LAB_SCREEN_VIEW_SETTINGS.READOUTS_SPACING,
      children: [
        readout(
          labels.timeReadoutPatternStringProperty,
          model.runTimeProperty,
          LAB_SCREEN_VIEW_SETTINGS.READOUTS_DECIMALS,
        ),
        readout(
          labels.positionReadoutPatternStringProperty,
          model.positionXProperty,
          LAB_SCREEN_VIEW_SETTINGS.POSITION_READOUT_PATTERN_READOUT_DECIMALS,
        ),
        readout(
          labels.velocityReadoutPatternStringProperty,
          model.velocityXProperty,
          LAB_SCREEN_VIEW_SETTINGS.READOUTS_DECIMALS,
        ),
        readout(
          labels.accelerationReadoutPatternStringProperty,
          model.accelerationXProperty,
          LAB_SCREEN_VIEW_SETTINGS.READOUTS_DECIMALS,
        ),
      ],
    });

    const runControls = new BackwardAccelerationPanel(
      new VBox({
        spacing: LAB_SCREEN_VIEW_SETTINGS.RUN_CONTROLS_SPACING,
        children: [
          new HBox({ spacing: LAB_SCREEN_VIEW_SETTINGS.RUN_CONTROLS_SPACING, children: [goButton, catchButton] }),
          returnButton,
          timeControl,
          readouts,
        ],
      }),
      { minWidth: MIDDLE_COLUMN_WIDTH, maxWidth: MIDDLE_COLUMN_WIDTH },
    );

    const middleColumn = new VBox({
      spacing: COLUMN_SPACING,
      align: "left",
      children: [predictionsPanel, signTable, runControls],
      left: leftColumn.right + COLUMN_SPACING,
      top,
    });

    // ── Bottom: the bench ───────────────────────────────────────────────────────
    const trackNode = new TrackNode(model);
    trackNode.left = middleColumn.right + COLUMN_SPACING;
    trackNode.bottom = bounds.maxY - SCREEN_VIEW_MARGIN;

    const runStatusProperty = createRunStatusProperty(model);
    const statusText = new Text(runStatusProperty, {
      font: STATUS_FONT,
      fill: BackwardAccelerationColors.textColorProperty,
    });
    statusText.maxWidth = bounds.maxX - SCREEN_VIEW_MARGIN - (middleColumn.right + COLUMN_SPACING);

    const runEndUtterance = new Utterance();
    model.runStateProperty.lazyLink((state) => {
      if (state === RunState.FINISHED) {
        runEndUtterance.alert = runStatusProperty.value;
        this.addAccessibleContextResponse(runEndUtterance);
      }
    });

    const resetAllButton = new ResetAllButton({
      ...FLAT_RESET_ALL_BUTTON_OPTIONS,
      listener: () => {
        model.reset();
        model.notebook.reset();
        timeSpeedProperty.reset();
      },
      right: bounds.maxX - SCREEN_VIEW_MARGIN,
      bottom: bounds.maxY - SCREEN_VIEW_MARGIN,
    });

    statusText.left = middleColumn.right + COLUMN_SPACING + LAB_SCREEN_VIEW_SETTINGS.STATUS_LEFT_GAP;
    statusText.top = graphArea.bottom + LAB_SCREEN_VIEW_SETTINGS.STATUS_TOP_GAP;

    this.children = [
      leftColumn,
      middleColumn,
      graphArea,
      statusText,
      trackNode,
      resetAllButton,
      listParent,
      new Node({
        pdomOrder: [
          experimentPanel.comboBox,
          ...setupPanel.focusOrder,
          trackNode.cartNode,
          goButton,
          catchButton,
          returnButton,
          timeControl,
          ...predictionsPanel.focusOrder,
          ...graphArea.focusOrder,
          ...signTable.focusOrder,
          resetAllButton,
        ],
      }),
    ];
  }
}
