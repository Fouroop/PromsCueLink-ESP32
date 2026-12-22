import { BlePacketLog, DisplayProfile, DisplaySettings, TeleprompterScript } from "../types";

// Nordic UART Service (NUS) standard BLE UUIDs for ESP32 / ESP32-S3
export const BLE_NUS_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
export const BLE_NUS_RX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"; // Write to ESP32
export const BLE_NUS_TX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"; // Notify from ESP32

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface BleSyncCallbacks {
  onLog: (entry: BlePacketLog) => void;
  onDisconnect: () => void;
  onDeviceMessage?: (message: string) => void;
}

interface BluetoothCharacteristicLike {
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValue?: (data: BufferSource) => Promise<void>;
  startNotifications: () => Promise<BluetoothCharacteristicLike>;
  addEventListener: (event: string, listener: (e: Event) => void) => void;
  value?: DataView;
}

interface BluetoothDeviceLike {
  name?: string;
  id: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<{
        getCharacteristic: (uuid: string) => Promise<BluetoothCharacteristicLike>;
      }>;
    }>;
    disconnect: () => void;
  };
  addEventListener: (event: string, listener: () => void) => void;
}

function nowTime(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function makeLogId(): string {
  return `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export class Esp32BleClient {
  private device: BluetoothDeviceLike | null = null;
  private rxChar: BluetoothCharacteristicLike | null = null;
  private txChar: BluetoothCharacteristicLike | null = null;
  private callbacks: BleSyncCallbacks | null = null;
  private isSimulated = false;
  private mtuChunkBytes = 120;
  private writeQueue: Promise<void> = Promise.resolve();

  public isWebBluetoothSupported(): boolean {
    return typeof navigator !== "undefined" && "bluetooth" in navigator;
  }

  public getDeviceName(): string {
    if (this.isSimulated) return "CueLink-ESP32-S3 (虚拟仿真)";
    return this.device?.name || "ESP32-Teleprompter";
  }

  public setCallbacks(callbacks: BleSyncCallbacks) {
    this.callbacks = callbacks;
  }

  public setMtuChunkBytes(bytes: number) {
    this.mtuChunkBytes = Math.max(20, Math.min(240, Math.floor(bytes)));
  }

  public async connectReal(): Promise<string> {
    if (!this.isWebBluetoothSupported()) {
      throw new Error("当前浏览器不支持 Web Bluetooth，请使用 Chrome / Edge / Bluefy 或开启虚拟 ESP32 仿真。");
    }

    const nav = navigator as Navigator & {
      bluetooth: {
        requestDevice: (options: {
          filters?: Array<{ namePrefix?: string; services?: string[] }>;
          optionalServices?: string[];
          acceptAllDevices?: boolean;
        }) => Promise<BluetoothDeviceLike>;
      };
    };

    const device = await nav.bluetooth.requestDevice({
      filters: [{ services: [BLE_NUS_SERVICE_UUID] }, { namePrefix: "CueLink" }, { namePrefix: "ESP32" }],
      optionalServices: [BLE_NUS_SERVICE_UUID],
    });

    if (!device.gatt) {
      throw new Error("所选蓝牙设备不支持 GATT 连接。");
    }

    device.addEventListener("gattserverdisconnected", () => {
      this.rxChar = null;
      this.txChar = null;
      this.isSimulated = false;
      this.callbacks?.onDisconnect();
    });

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(BLE_NUS_SERVICE_UUID);
    const rx = await service.getCharacteristic(BLE_NUS_RX_UUID);

    try {
      const tx = await service.getCharacteristic(BLE_NUS_TX_UUID);
      await tx.startNotifications();
      tx.addEventListener("characteristicvaluechanged", (ev: Event) => {
        const target = ev.target as unknown as BluetoothCharacteristicLike;
        if (target?.value) {
          const text = decoder.decode(target.value).trim();
          this.callbacks?.onLog({
            id: makeLogId(),
            timestamp: nowTime(),
            direction: "RX",
            command: "NOTIFY",
            bytes: target.value.byteLength,
            payload: text,
            status: "ok",
          });
          this.callbacks?.onDeviceMessage?.(text);
        }
      });
      this.txChar = tx;
    } catch {
      // TX notify is optional on minimal firmware
    }

    this.device = device;
    this.rxChar = rx;
    this.isSimulated = false;

    const name = device.name || "ESP32-Teleprompter";
    this.callbacks?.onLog({
      id: makeLogId(),
      timestamp: nowTime(),
      direction: "RX",
      command: "READY",
      bytes: 16,
      payload: `{"connected":"${name}","mtu":${this.mtuChunkBytes}}`,
      status: "ok",
    });

    return name;
  }

  public connectSimulated(): string {
    this.disconnect();
    this.isSimulated = true;
    const name = "CueLink-ESP32-S3 (虚拟仿真)";
    this.callbacks?.onLog({
      id: makeLogId(),
      timestamp: nowTime(),
      direction: "RX",
      command: "SIM_OK",
      bytes: 34,
      payload: `{"fw":"1.2.0","screen":"ready","mtu":${this.mtuChunkBytes}}`,
      status: "ok",
    });
    return name;
  }

  public disconnect() {
    if (this.device?.gatt?.connected) {
      this.device.gatt.disconnect();
    }
    this.device = null;
    this.rxChar = null;
    this.txChar = null;
    this.isSimulated = false;
  }

  private async writeFrame(command: string, jsonPayload: string, highPriority = false): Promise<number> {
    const line = `${jsonPayload}\n`;
    const bytes = encoder.encode(line);
    const totalBytes = bytes.byteLength;

    if (!this.isSimulated && !this.rxChar) {
      this.callbacks?.onLog({
        id: makeLogId(),
        timestamp: nowTime(),
        direction: "TX",
        command,
        bytes: totalBytes,
        payload: jsonPayload.length > 96 ? `${jsonPayload.slice(0, 96)}…` : jsonPayload,
        status: "queued",
      });
      return totalBytes;
    }

    const doWrite = async () => {
      if (this.rxChar && !this.isSimulated) {
        const step = this.mtuChunkBytes;
        for (let offset = 0; offset < bytes.byteLength; offset += step) {
          const chunk = bytes.slice(offset, offset + step);
          if (highPriority && this.rxChar.writeValueWithoutResponse) {
            await this.rxChar.writeValueWithoutResponse(chunk);
          } else if (this.rxChar.writeValueWithResponse) {
            await this.rxChar.writeValueWithResponse(chunk);
          } else if (this.rxChar.writeValue) {
            await this.rxChar.writeValue(chunk);
          }
        }
      }
      this.callbacks?.onLog({
        id: makeLogId(),
        timestamp: nowTime(),
        direction: "TX",
        command,
        bytes: totalBytes,
        payload: jsonPayload.length > 96 ? `${jsonPayload.slice(0, 96)}…` : jsonPayload,
        status: "ok",
      });
    };

    this.writeQueue = this.writeQueue.then(doWrite).catch((err) => {
      this.callbacks?.onLog({
        id: makeLogId(),
        timestamp: nowTime(),
        direction: "TX",
        command,
        bytes: totalBytes,
        payload: err instanceof Error ? err.message : "BLE write failed",
        status: "error",
      });
    });

    await this.writeQueue;
    return totalBytes;
  }

  public async sendConfig(profile: DisplayProfile, settings: DisplaySettings) {
    return this.writeFrame(
      "CFG",
      JSON.stringify({
        t: "cfg",
        res: profile.resolution,
        drv: profile.driverChip,
        fs: settings.fontSize,
        br: settings.brightness,
        mx: settings.mirrorX ? 1 : 0,
        my: settings.mirrorY ? 1 : 0,
        gl: settings.showGuideLine ? 1 : 0,
        pb: settings.showProgressBar ? 1 : 0,
        yo: Math.round(settings.subtitleOffsetY),
        lg: Number(settings.lineGap.toFixed(2)),
      })
    );
  }

  public async sendScript(
    script: TeleprompterScript,
    profile: DisplayProfile,
    settings: DisplaySettings,
    onProgress?: (current: number, total: number) => void
  ): Promise<{ packets: number; bytes: number }> {
    let totalBytes = 0;
    let packets = 0;

    totalBytes += await this.writeFrame(
      "BEGIN",
      JSON.stringify({
        t: "begin",
        id: script.id.slice(0, 16),
        title: script.title.slice(0, 24),
        m: script.mode === "outline" ? 1 : 0,
        n: script.segments.length,
        wpm: settings.targetWpm,
        res: profile.resolution,
      })
    );
    packets += 1;

    for (let i = 0; i < script.segments.length; i += 1) {
      const seg = script.segments[i];
      const displayLine =
        script.mode === "outline" && seg.outlineTitle
          ? `${seg.outlineTitle}${seg.bulletPoints?.length ? " · " + seg.bulletPoints.join(" / ") : ""}`
          : seg.text;
      const payload = JSON.stringify({
        t: "ln",
        i,
        s: displayLine,
        ot: seg.outlineTitle ? seg.outlineTitle.slice(0, 24) : undefined,
        sf: Number(seg.speedFactor.toFixed(2)),
        p: seg.pauseAfterMs,
        e: seg.emphasis === "key" ? 1 : seg.emphasis === "slow" ? 2 : 0,
        h: seg.highlights.map((hl) => ({
          w: hl.phrase,
          k: hl.kind[0],
        })),
      });
      totalBytes += await this.writeFrame(`LN#${i + 1}`, payload);
      packets += 1;
      onProgress?.(i + 1, script.segments.length);
      // Small pacing delay prevents ESP32 RX ring buffer overflow on small boards
      await new Promise((r) => setTimeout(r, this.isSimulated ? 35 : 20));
    }

    totalBytes += await this.writeFrame("END", JSON.stringify({ t: "end", n: script.segments.length }));
    packets += 1;

    return { packets, bytes: totalBytes };
  }

  public async sendControl(params: {
    playing: boolean;
    index: number;
    progress: number;
    speed: number;
    wpm: number;
    offsetY?: number;
  }) {
    return this.writeFrame(
      "CTRL",
      JSON.stringify({
        t: "c",
        p: params.playing ? 1 : 0,
        i: params.index,
        r: Number(params.progress.toFixed(3)),
        v: Number(params.speed.toFixed(2)),
        w: Math.round(params.wpm),
        yo: typeof params.offsetY === "number" ? Math.round(params.offsetY) : 0,
      }),
      true
    );
  }
}

export const bleClient = new Esp32BleClient();
