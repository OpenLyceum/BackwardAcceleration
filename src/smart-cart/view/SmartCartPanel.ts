import { SMART_CART_PANEL_SETTINGS } from "../../BackwardAccelerationConstants.js";
/**
 * SmartCartPanel.ts
 *
 * The real Smart Cart's connection: Connect / Disconnect, the cart's name or
 * connection state, any errorProperty, Change Sign, and a liveProperty position readout that moves
 * when the cart is pushed — the quickest check that the right cart is connected and
 * that its sign is the way the student wants. When the browser cannot use Web
 * Bluetooth at all, the panel says why instead. Adapted from CartCollisions.
 */

import { DerivedProperty } from "scenerystack/axon";
import { toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { HBox, type Node, RichText, Text, VBox } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import { Checkbox, RectangularPushButton } from "scenerystack/sun";
import BackwardAccelerationColors from "../../BackwardAccelerationColors.js";
import {
  FLAT_PANEL_PUSH_BUTTON_OPTIONS,
  LIGHT_SURFACE_TEXT_FILL,
} from "../../common/BackwardAccelerationButtonOptions.js";
import { BACKWARD_ACCELERATION_CHECKBOX_OPTIONS } from "../../common/BackwardAccelerationControlOptions.js";
import { BackwardAccelerationPanel } from "../../common/BackwardAccelerationPanel.js";
import { StringManager } from "../../i18n/StringManager.js";
import backwardAccelerationQueryParameters from "../../preferences/backwardAccelerationQueryParameters.js";
import { BluetoothStatus, type BluetoothStatusValue } from "../model/bluetoothSupport.js";
import { ConnectionState, type SmartCartChannel } from "../model/SmartCartChannel.js";

const FONT = new PhetFont(SMART_CART_PANEL_SETTINGS.FONT_SIZE);

export class SmartCartPanel extends BackwardAccelerationPanel {
  public readonly focusOrder: readonly Node[];

  public constructor(channel: SmartCartChannel, bluetoothStatus: BluetoothStatusValue, width: number) {
    const labels = StringManager.getInstance().getLabelStrings();
    const a11y = StringManager.getInstance().getA11yStrings().common.controls;
    const innerWidth = width - 24;
    const bluetoothAvailable = bluetoothStatus === BluetoothStatus.AVAILABLE;

    const statusProperty = new DerivedProperty(
      [
        channel.connectionStateProperty,
        channel.deviceNameProperty,
        labels.notConnectedStringProperty,
        labels.connectingStringProperty,
      ],
      (state, name, notConnected, connecting) =>
        state === ConnectionState.CONNECTED
          ? (name ?? "")
          : state === ConnectionState.CONNECTING
            ? connecting
            : notConnected,
    );
    const errorProperty = new DerivedProperty(
      [channel.errorMessageProperty, labels.connectionLostStringProperty],
      (message, lost) => (message === null ? "" : message === "disconnected" ? lost : message),
    );
    const liveProperty = new DerivedProperty(
      [channel.livePositionProperty, channel.connectionStateProperty, labels.livePositionPatternStringProperty],
      (position, state, pattern) =>
        state === ConnectionState.CONNECTED ? StringUtils.fillIn(pattern, { value: toFixed(position, 3) }) : "",
    );
    const buttonLabelProperty = new DerivedProperty(
      [channel.connectionStateProperty, labels.connectStringProperty, labels.disconnectStringProperty],
      (state, connect, disconnect) => (state === ConnectionState.CONNECTED ? disconnect : connect),
    );
    const canPressProperty = new DerivedProperty(
      [channel.connectionStateProperty],
      (state) => bluetoothAvailable && state !== ConnectionState.CONNECTING,
    );

    const connectButton = new RectangularPushButton({
      ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
      content: new Text(buttonLabelProperty, {
        font: new PhetFont({ size: SMART_CART_PANEL_SETTINGS.CONNECT_BUTTON_FONT_SIZE, weight: "bold" }),
        fill: LIGHT_SURFACE_TEXT_FILL,
        maxWidth: SMART_CART_PANEL_SETTINGS.CONNECT_BUTTON_MAX_WIDTH,
      }),
      enabledProperty: canPressProperty,
      accessibleName: a11y.connectStringProperty,
      // Synchronous listener so the browser still sees a user gesture; connect() never rejects.
      listener: () => {
        if (channel.connectionStateProperty.value === ConnectionState.CONNECTED) {
          channel.disconnect().catch(() => undefined);
        } else {
          channel.connect().catch(() => undefined);
        }
      },
    });

    const changeSignCheckbox = new Checkbox(
      channel.changeSignProperty,
      new Text(labels.changeSignStringProperty, {
        font: FONT,
        fill: BackwardAccelerationColors.textColorProperty,
        maxWidth: innerWidth - SMART_CART_PANEL_SETTINGS.CHANGE_SIGN_CHECKBOX_MAX_WIDTH_OFFSET,
      }),
      { ...BACKWARD_ACCELERATION_CHECKBOX_OPTIONS, accessibleName: a11y.changeSignStringProperty },
    );

    const unsupportedMessage =
      bluetoothStatus === BluetoothStatus.INSECURE_CONTEXT
        ? labels.bluetoothInsecureStringProperty
        : bluetoothStatus === BluetoothStatus.UNSUPPORTED_BROWSER
          ? labels.bluetoothUnsupportedStringProperty
          : null;

    super(
      new VBox({
        align: "left",
        spacing: SMART_CART_PANEL_SETTINGS.SPACING,
        children: [
          new HBox({
            spacing: SMART_CART_PANEL_SETTINGS.ITEM_1_SPACING,
            children: [
              new Text(labels.smartCartStringProperty, {
                font: new PhetFont({ size: SMART_CART_PANEL_SETTINGS.TITLE_FONT_SIZE, weight: "bold" }),
                fill: BackwardAccelerationColors.cartBodyColorProperty,
                maxWidth: SMART_CART_PANEL_SETTINGS.TITLE_MAX_WIDTH,
              }),
              connectButton,
            ],
          }),
          new Text(statusProperty, {
            font: FONT,
            fill: BackwardAccelerationColors.textColorProperty,
            maxWidth: innerWidth,
          }),
          new Text(errorProperty, {
            font: new PhetFont(SMART_CART_PANEL_SETTINGS.ERROR_FONT_SIZE),
            fill: BackwardAccelerationColors.warningColorProperty,
            maxWidth: innerWidth,
          }),
          ...(unsupportedMessage
            ? [
                new RichText(unsupportedMessage, {
                  font: new PhetFont(SMART_CART_PANEL_SETTINGS.ERROR_FONT_SIZE),
                  fill: BackwardAccelerationColors.warningColorProperty,
                  lineWrap: innerWidth,
                }),
              ]
            : []),
          changeSignCheckbox,
          new Text(liveProperty, {
            font: FONT,
            fill: BackwardAccelerationColors.textColorProperty,
            maxWidth: innerWidth,
          }),
          ...(backwardAccelerationQueryParameters.showDiagnostics
            ? [
                new Text(channel.diagnosticProperty, {
                  font: new PhetFont(SMART_CART_PANEL_SETTINGS.DIAGNOSTIC_FONT_SIZE),
                  fill: BackwardAccelerationColors.warningColorProperty,
                  maxWidth: innerWidth,
                }),
              ]
            : []),
        ],
      }),
      { minWidth: width, maxWidth: width, isDisposable: false },
    );

    this.focusOrder = [connectButton, changeSignCheckbox];
  }
}
