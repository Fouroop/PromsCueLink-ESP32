import { Bluetooth, BluetoothOff, Code2, Monitor, RefreshCw, Send, Trash2 } from "lucide-react";
import { DISPLAY_PROFILES } from "../data/presets";
import {
  BleConnectionMode,
  BlePacketLog,
  DisplayProfile,
  DisplaySettings,
} from "../types";
import { BLE_NUS_RX_UUID, BLE_NUS_SERVICE_UUID, BLE_NUS_TX_UUID } from "../lib/bleService";

interface BluetoothPanelProps {
  bleMode: BleConnectionMode;
  deviceName: string;
  bleError: string | null;
  bleSupported: boolean;
  mtuBytes: number;
  packetLogs: BlePacketLog[];
  settings: DisplaySettings;
  profile: DisplayProfile;
  onConnectReal: () => void;
  onConnectSimulated: () => void;
  onDisconnect: () => void;
  onChangeMtu: (bytes: number) => void;
  onClearLogs: () => void;
  onUpdateSettings: (patch: Partial<DisplaySettings>) => void;
  onSyncConfigNow: () => void;
  onOpenFirmware: () => void;
}

export function BluetoothPanel({
  bleMode,
  deviceName,
  bleError,
  bleSupported,
  mtuBytes,
  packetLogs,
  settings,
  profile,
  onConnectReal,
  onConnectSimulated,
  onDisconnect,
  onChangeMtu,
  onClearLogs,
  onUpdateSettings,
  onSyncConfigNow,
  onOpenFirmware,
}: BluetoothPanelProps) {
  const isConnected = bleMode === "connected" || bleMode === "simulated";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Connection & Hardware Screen Config */}
      <div className="lg:col-span-5 flex flex-col gap-6">
        <section className="rounded-xl border border-white/[0.08] bg-[#13161B] p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#F3F5F7]">蓝牙连接</h2>
              <p className="mt-1 text-xs text-[#9AA4B2]">
                {isConnected
                  ? `已连接 ${deviceName}`
                  : bleMode === "connecting"
                  ? "正在搜索附近的 ESP32 设备…"
                  : "通过 Web Bluetooth (NUS 协议) 直连 ESP32"}
              </p>
            </div>
            <span className="text-xs font-mono text-[#9AA4B2]">
              {bleMode === "connected"
                ? "BLE 在线"
                : bleMode === "simulated"
                ? "仿真在线"
                : "未连接"}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {!isConnected ? (
              <>
                <button
                  type="button"
                  onClick={onConnectReal}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-[#0B0D10] hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <Bluetooth className="h-4 w-4" />
                  配对真实 ESP32
                </button>
                <button
                  type="button"
                  onClick={onConnectSimulated}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#1A1F27] px-4 py-2.5 text-sm font-medium text-[#F3F5F7] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                >
                  <Monitor className="h-4 w-4" />
                  启用虚拟 ESP32
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onSyncConfigNow}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-[#0B0D10] hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  同步屏显参数
                </button>
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#1A1F27] px-4 py-2 text-xs font-medium text-[#F3F5F7] hover:text-rose-300 hover:border-rose-400/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <BluetoothOff className="h-3.5 w-3.5" />
                  断开连接
                </button>
              </>
            )}
          </div>

          {!bleSupported && (
            <p className="text-xs text-amber-300/90 leading-relaxed">
              当前浏览器环境未暴露 Web Bluetooth API（如 iOS Safari 或部分内嵌视图）。可点击“启用虚拟 ESP32”完整体验协议与同步流程，或使用 Chrome / Edge / Bluefy 连接真机。
            </p>
          )}

          {bleError && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {bleError}
            </div>
          )}

          <div className="pt-3 border-t border-white/[0.06] flex flex-col gap-2 text-xs">
            <label className="flex items-center justify-between gap-3">
              <span className="text-[#9AA4B2]">分包 MTU 载荷</span>
              <span className="font-mono tabular-nums text-[#F3F5F7]">{mtuBytes} Bytes</span>
            </label>
            <input
              type="range"
              min={20}
              max={200}
              step={10}
              value={mtuBytes}
              onChange={(e) => onChangeMtu(Number(e.target.value))}
              className="studio-slider w-full"
            />
            <div className="mt-2 flex flex-col gap-1 font-mono text-[11px] text-[#647082]">
              <div className="truncate">SVC: {BLE_NUS_SERVICE_UUID}</div>
              <div className="truncate">RX : {BLE_NUS_RX_UUID}</div>
              <div className="truncate">TX : {BLE_NUS_TX_UUID}</div>
            </div>
          </div>
        </section>

        {/* Screen Hardware Profile */}
        <section className="rounded-xl border border-white/[0.08] bg-[#13161B] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F3F5F7]">ESP32 屏幕规格</h2>
            <span className="text-xs font-mono text-[#9AA4B2]">{profile.driverChip}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {DISPLAY_PROFILES.map((item) => {
              const selected = item.id === settings.profileId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onUpdateSettings({ profileId: item.id })}
                  className={`text-left rounded-lg border p-3 transition-colors ${
                    selected
                      ? "border-amber-400/70 bg-amber-500/10"
                      : "border-white/[0.08] bg-[#0B0D10]/50 hover:border-white/20"
                  }`}
                >
                  <div className="text-sm font-medium text-[#F3F5F7]">{item.name}</div>
                  <div className="mt-1 text-xs font-mono text-[#9AA4B2] tabular-nums">
                    {item.resolution} · {item.panelType}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-white/[0.06] flex flex-col gap-3 text-xs">
            <label className="flex items-center gap-3">
              <span className="w-16 text-[#9AA4B2] shrink-0">字号大小</span>
              <input
                type="range"
                min={18}
                max={38}
                value={settings.fontSize}
                onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                className="studio-slider flex-1"
              />
              <span className="w-10 text-right font-mono tabular-nums text-[#F3F5F7]">
                {settings.fontSize}px
              </span>
            </label>
            <label className="flex items-center gap-3">
              <span className="w-16 text-[#9AA4B2] shrink-0">屏幕亮度</span>
              <input
                type="range"
                min={20}
                max={100}
                value={settings.brightness}
                onChange={(e) => onUpdateSettings({ brightness: Number(e.target.value) })}
                className="studio-slider flex-1"
              />
              <span className="w-10 text-right font-mono tabular-nums text-[#F3F5F7]">
                {settings.brightness}%
              </span>
            </label>

            <div className="grid grid-cols-2 gap-2 pt-1">
              {[
                { key: "mirrorX", label: "水平镜像 (分光镜)" },
                { key: "mirrorY", label: "垂直翻转" },
                { key: "showGuideLine", label: "显示视线辅助线" },
                { key: "showProgressBar", label: "显示底部进度条" },
              ].map((opt) => {
                const active = settings[opt.key as keyof DisplaySettings] as boolean;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ [opt.key]: !active } as Partial<DisplaySettings>)
                    }
                    className={`rounded-lg border px-3 py-2 text-xs font-medium text-left transition-colors ${
                      active
                        ? "border-amber-400/50 bg-amber-500/12 text-amber-300"
                        : "border-white/10 bg-[#0B0D10]/50 text-[#9AA4B2] hover:text-[#F3F5F7]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={onOpenFirmware}
                className="inline-flex items-center gap-1.5 text-xs text-[#9AA4B2] hover:text-amber-300 transition-colors"
              >
                <Code2 className="h-3.5 w-3.5" />
                查看或下载配套 ESP32 Arduino 固件源码
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Right: Real-time BLE Packet Inspector */}
      <section className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#13161B] p-5 flex flex-col gap-3 min-h-[420px]">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-[#F3F5F7]">蓝牙数据帧记录</h2>
            <p className="mt-0.5 text-xs text-[#9AA4B2] tabular-nums">
              已记录 {packetLogs.length} 条 TX/RX 指令帧
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSyncConfigNow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A1F27] px-3 py-1.5 text-xs text-[#F3F5F7] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              发心跳帧
            </button>
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A1F27] px-3 py-1.5 text-xs text-[#9AA4B2] hover:text-[#F3F5F7] transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto max-h-[540px]">
          {packetLogs.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-xs text-[#647082]">
              暂无数据帧。点击“发送到 ESP32”或调整播放控制即可看到实时 BLE 分包与控制指令。
            </div>
          ) : (
            <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
              <thead className="sticky top-0 bg-[#13161B] text-[#647082] border-b border-white/[0.08]">
                <tr>
                  <th className="py-2 pr-3 font-medium">时间</th>
                  <th className="py-2 pr-3 font-medium">方向</th>
                  <th className="py-2 pr-3 font-medium">指令</th>
                  <th className="py-2 pr-3 font-medium text-right">字节</th>
                  <th className="py-2 font-medium">载荷摘要</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {packetLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02]">
                    <td className="py-2 pr-3 text-[#647082] whitespace-nowrap">{log.timestamp}</td>
                    <td
                      className={`py-2 pr-3 whitespace-nowrap ${
                        log.direction === "TX" ? "text-amber-300" : "text-emerald-400"
                      }`}
                    >
                      {log.direction}
                    </td>
                    <td className="py-2 pr-3 text-[#F3F5F7] whitespace-nowrap">{log.command}</td>
                    <td className="py-2 pr-3 text-right text-[#9AA4B2] whitespace-nowrap">
                      {log.bytes}B
                    </td>
                    <td
                      className={`py-2 truncate max-w-[340px] ${
                        log.status === "error" ? "text-rose-300" : "text-[#9AA4B2]"
                      }`}
                      title={log.payload}
                    >
                      {log.payload}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
