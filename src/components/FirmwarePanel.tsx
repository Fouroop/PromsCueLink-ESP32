import { useMemo, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { DisplayProfile, DisplaySettings } from "../types";
import { generateEsp32Firmware } from "../lib/esp32Firmware";

interface FirmwarePanelProps {
  profile: DisplayProfile;
  settings: DisplaySettings;
}

const WIRING_SPI = [
  { screen: "VCC", esp32: "3.3V", note: "屏显供电" },
  { screen: "GND", esp32: "GND", note: "共地" },
  { screen: "SCK / SCLK", esp32: "GPIO 12", note: "SPI 时钟" },
  { screen: "MOSI / SDA", esp32: "GPIO 11", note: "SPI 数据" },
  { screen: "CS", esp32: "GPIO 10", note: "片选信号" },
  { screen: "DC / RS", esp32: "GPIO 9", note: "数据/命令" },
  { screen: "RST", esp32: "GPIO 14", note: "硬件复位" },
  { screen: "BLK / LED", esp32: "GPIO 13", note: "PWM 背光调光" },
];

const WIRING_I2C = [
  { screen: "VCC", esp32: "3.3V", note: "OLED 供电" },
  { screen: "GND", esp32: "GND", note: "共地" },
  { screen: "SCL", esp32: "GPIO 9", note: "I2C 时钟" },
  { screen: "SDA", esp32: "GPIO 8", note: "I2C 数据" },
];

export function FirmwarePanel({ profile, settings }: FirmwarePanelProps) {
  const [copied, setCopied] = useState(false);
  const code = useMemo(() => generateEsp32Firmware(profile, settings), [profile, settings]);
  const wiring = profile.monochrome ? WIRING_I2C : WIRING_SPI;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CueLink_ESP32_${profile.id}.ino`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#13161B] p-5 flex flex-col gap-4 h-fit">
        <div>
          <h2 className="text-base font-semibold text-[#F3F5F7]">硬件接线参考</h2>
          <p className="mt-1 text-xs text-[#9AA4B2]">
            {profile.name} · {profile.driverChip} ({profile.monochrome ? "I2C" : "SPI"})
          </p>
        </div>

        <table className="w-full text-left border-collapse text-xs">
          <thead className="text-[#647082] border-b border-white/[0.08]">
            <tr>
              <th className="py-2 font-medium">屏幕引脚</th>
              <th className="py-2 font-medium">ESP32-S3</th>
              <th className="py-2 font-medium text-right">说明</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05] font-mono">
            {wiring.map((row) => (
              <tr key={row.screen}>
                <td className="py-2 text-[#F3F5F7]">{row.screen}</td>
                <td className="py-2 text-amber-300">{row.esp32}</td>
                <td className="py-2 text-right font-sans text-[#9AA4B2]">{row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="pt-3 border-t border-white/[0.06] flex flex-col gap-1.5 text-xs text-[#9AA4B2] leading-relaxed">
          <div className="font-medium text-[#F3F5F7]">Arduino 依赖库</div>
          <div>1. NimBLE-Arduino (1.4+)</div>
          <div>2. ArduinoJson (7+)</div>
          <div>3. {profile.monochrome ? "U8g2 (含中文字库)" : "TFT_eSPI (配置对应驱动)"}</div>
        </div>
      </section>

      <section className="lg:col-span-8 rounded-xl border border-white/[0.08] bg-[#13161B] overflow-hidden flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-[#F3F5F7]">
              ESP32 BLE 固件源码
            </h2>
            <p className="mt-0.5 text-xs font-mono text-[#9AA4B2]">
              CueLink_ESP32_{profile.id}.ino
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#1A1F27] px-3 py-1.5 text-xs font-medium text-[#F3F5F7] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "已复制" : "复制代码"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-[#0B0D10] hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              下载 .ino
            </button>
          </div>
        </div>
        <pre className="m-0 max-h-[600px] overflow-auto bg-[#0B0D10] p-5 font-mono text-xs leading-relaxed text-[#D8DEE9]">
          <code>{code}</code>
        </pre>
      </section>
    </div>
  );
}
