import { BLUETOOTH_SMART_CART_SETTINGS } from "../../BackwardAccelerationConstants.js";
/**
 * BluetoothSmartCart.ts
 *
 * A Smart Cart over Web Bluetooth. Connection, sensor discovery and command
 * writes come from the `pasco-ble` library (OpenPhysics/pascoTS); sampling does
 * not. pasco-ble only offers one-shot reads, and a one-shot read of the cart's
 * position sensor carries no live encoder count (see smartCartStream.ts). So this
 * subclasses its device class to start the cart's own periodic sampler, and
 * takes the streamed packets itself — decoding them, timestamping them on the
 * cart's clock, and acknowledging them as PASCO's protocol requires.
 *
 * The library (and the mathjs it depends on) is loaded on demand, the first time a
 * Smart Cart screen is built, so the Lab screen never pays for it.
 *
 * Keep protocol logic in sync with CartCollisions
 * `src/smart-carts/model/BluetoothSmartCart.ts` (sim-specific import + screen
 * wording only).
 */

import {
  DeviceSelectionCancelled,
  PositionSensorMissing,
  type SmartCartReading,
  type SmartCartStreamSample,
  type TSmartCartDevice,
} from "./SmartCartDevice.js";
import {
  forceSamples,
  isStreamPacket,
  PositionStreamDecoder,
  STREAM_ACK_INTERVAL,
  setSamplePeriodCommand,
  startSamplingCommand,
  stopSamplingCommand,
  streamAckCommand,
} from "./smartCartStream.js";

type PascoBleModule = typeof import("pasco-ble");

let modulePromise: Promise<PascoBleModule> | null = null;

/** Starts loading pasco-ble; safe to call repeatedly. */
export function preloadPascoBle(): Promise<PascoBleModule> {
  if (modulePromise === null) {
    modulePromise = import("pasco-ble");
    // A failed load is reported when the student connects; don't leave it unhandled here.
    modulePromise.catch(() => undefined);
  }
  return modulePromise;
}

/** Name prefix every Smart Cart advertises. */
const SMART_CART_PREFIX = "Smart Cart";

/** PASCO sensor ids of the cart's position and force channels (datasheets). */
const POSITION_SENSOR_ID: number = BLUETOOTH_SMART_CART_SETTINGS.POSITION_SENSOR_ID;
const FORCE_SENSOR_ID: number = BLUETOOTH_SMART_CART_SETTINGS.FORCE_SENSOR_ID;

/**
 * Builds the subclass once the library has loaded. Periodic packets on a sensor
 * service go to `streamHandler` and are *not* passed on: pasco-ble would decode
 * them as well and acknowledge with a one-byte packet the cart does not expect.
 */
function createStreamingDeviceClass(module: PascoBleModule) {
  return class StreamingPascoDevice extends module.PASCOBLEDevice {
    public streamHandler: ((serviceId: number, data: number[]) => void) | null = null;

    public channels() {
      return this._sensorManager.state.getChannels();
    }

    public sendCommand(serviceId: number, command: number[]): Promise<void> {
      return this.write(serviceId, command);
    }

    public sendStreamAck(serviceId: number, command: number[]): Promise<void> {
      return this._protocol.sendAck(serviceId, command);
    }

    protected override _handleNotification(serviceId: number, data: number[]): void {
      if (serviceId > 0 && this.streamHandler !== null && isStreamPacket(data)) {
        this.streamHandler(serviceId, data);
        return;
      }
      super._handleNotification(serviceId, data);
    }
  };
}

type StreamingDevice = InstanceType<ReturnType<typeof createStreamingDeviceClass>>;

export class BluetoothSmartCart implements TSmartCartDevice {
  private device: StreamingDevice | null = null;
  private readonly disconnectListeners: (() => void)[] = [];
  private streamStats = "";
  private missed = 0;

  public get name(): string | null {
    return this.device?.name ?? null;
  }

  public get diagnostic(): string {
    return this.streamStats;
  }

  public get missedPackets(): number {
    return this.missed;
  }

  public isConnected(): boolean {
    return this.device?.isConnected() ?? false;
  }

  public async connect(): Promise<void> {
    const module = await preloadPascoBle();
    const StreamingPascoDevice = createStreamingDeviceClass(module);
    const device = new StreamingPascoDevice({
      connectionTimeout: BLUETOOTH_SMART_CART_SETTINGS.CONNECTION_TIMEOUT_MS,
    });
    const found = await device.scan(SMART_CART_PREFIX);
    const chosen = found[0];
    if (chosen === undefined) {
      throw new DeviceSelectionCancelled();
    }
    try {
      await device.connect(chosen);
    } catch (error) {
      // It may have failed after the link opened (e.g. during discovery); don't keep hold of the cart.
      await device.disconnect().catch(() => undefined);
      throw error;
    }
    this.device = device;
    device.on("disconnected", () => {
      // Only the current cart can be lost: not one already released, nor one replaced by another.
      if (this.device === device) {
        this.device = null;
        for (const listener of this.disconnectListeners) {
          listener();
        }
      }
    });
  }

  public async disconnect(): Promise<void> {
    const device = this.device;
    this.device = null;
    if (device !== null) {
      device.streamHandler = null;
      await device.sendCommand(0, stopSamplingCommand()).catch(() => undefined);
      await device.disconnect();
    }
  }

  public async startStreaming(periodMs: number, onSample: (sample: SmartCartStreamSample) => void): Promise<void> {
    const device = this.device;
    if (device === null) {
      throw new Error("Smart Cart is not connected");
    }
    const channels = [...device.channels()].sort((a, b) => a.id - b.id);
    const positionChannel = channels.find((channel) => channel.sensor_id === POSITION_SENSOR_ID);
    const forceChannel = channels.find((channel) => channel.sensor_id === FORCE_SENSOR_ID);
    if (positionChannel === undefined) {
      throw new PositionSensorMissing("This Smart Cart reported no position sensor");
    }
    const positionService = positionChannel.id + 1;
    const forceService = forceChannel === undefined ? null : forceChannel.id + 1;

    // A previous session may have left the sampler running.
    await device.sendCommand(0, stopSamplingCommand()).catch(() => undefined);
    for (const channel of channels) {
      await device.sendCommand(channel.id + 1, setSamplePeriodCommand(periodMs));
    }

    const decoder = new PositionStreamDecoder(periodMs, performance.now());
    let latestForce = Number.NaN;
    const packetsSinceAck = new Map<number, number>();
    let packets = 0;
    this.missed = 0;

    device.streamHandler = (serviceId, data) => {
      packets++;
      const count = (packetsSinceAck.get(serviceId) ?? 0) + 1;
      if (count >= STREAM_ACK_INTERVAL) {
        packetsSinceAck.set(serviceId, 0);
        device.sendStreamAck(serviceId, streamAckCommand(data[0] ?? 0)).catch(() => undefined);
      } else {
        packetsSinceAck.set(serviceId, count);
      }

      if (serviceId === forceService) {
        latestForce = forceSamples(data).at(-1) ?? latestForce;
      } else if (serviceId === positionService) {
        const samples = decoder.decode(data);
        this.missed = decoder.missedPackets;
        for (const sample of samples) {
          onSample({ timeMs: sample.timeMs, position: sample.position, force: latestForce });
        }
        this.streamStats = `counts ${decoder.totalCounts} · packets ${packets} · missed ${decoder.missedPackets}`;
      }
    };

    await device.sendCommand(0, startSamplingCommand(periodMs, channels.length));
  }

  public async stopStreaming(): Promise<void> {
    const device = this.device;
    if (device !== null) {
      device.streamHandler = null;
      await device.sendCommand(0, stopSamplingCommand());
    }
  }

  public async read(): Promise<SmartCartReading> {
    const device = this.device;
    if (device === null) {
      return { position: null, force: null };
    }
    const values = await device.readDataList(["Position", "Force"]);
    return { position: values["Position"] ?? null, force: values["Force"] ?? null };
  }

  public onUnexpectedDisconnect(listener: () => void): void {
    this.disconnectListeners.push(listener);
  }
}
