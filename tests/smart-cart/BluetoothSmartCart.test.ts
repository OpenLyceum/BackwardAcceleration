import { describe, expect, it, vi } from "vitest";
import { BluetoothSmartCart } from "../../src/smart-cart/model/BluetoothSmartCart.js";

/** Stands in for pasco-ble's device class; every instance built is kept in `devices`. */
const { devices, behaviour, FakePascoDevice } = vi.hoisted(() => {
  const built: { drop: () => void; released: boolean }[] = [];
  const settings = { failConnect: false };
  class Device {
    public released = false;
    private readonly listeners: (() => void)[] = [];
    public constructor() {
      built.push(this);
    }
    public scan() {
      return Promise.resolve([{ name: "Smart Cart 000-001" }]);
    }
    public connect() {
      return settings.failConnect ? Promise.reject(new Error("discovery failed")) : Promise.resolve();
    }
    public disconnect() {
      this.released = true;
      this.drop();
      return Promise.resolve();
    }
    public write() {
      return Promise.resolve();
    }
    public on(_event: string, listener: () => void) {
      this.listeners.push(listener);
    }
    public drop() {
      for (const listener of this.listeners) {
        listener();
      }
    }
  }
  return { devices: built, behaviour: settings, FakePascoDevice: Device };
});

vi.mock("pasco-ble", () => ({ PASCOBLEDevice: FakePascoDevice }));

describe("BluetoothSmartCart", () => {
  it("reports only the current cart's disconnection", async () => {
    const cart = new BluetoothSmartCart();
    const lost = vi.fn();
    cart.onUnexpectedDisconnect(lost);
    await cart.connect();
    const first = devices.at(-1);
    await cart.disconnect();
    expect(lost).not.toHaveBeenCalled();
    await cart.connect();
    first?.drop(); // a late event from the cart already released
    expect(lost).not.toHaveBeenCalled();
    devices.at(-1)?.drop();
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it("releases a cart whose connection failed partway", async () => {
    behaviour.failConnect = true;
    const cart = new BluetoothSmartCart();
    await expect(cart.connect()).rejects.toThrow("discovery failed");
    behaviour.failConnect = false;
    expect(devices.at(-1)?.released).toBe(true);
  });
});
