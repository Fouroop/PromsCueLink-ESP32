import { DisplayProfile, DisplaySettings, TeleprompterScript } from "../types";

export const DISPLAY_PROFILES: DisplayProfile[] = [
  {
    id: "oled_13",
    name: "1.3 寸 OLED 双色屏",
    resolution: "128×64",
    width: 128,
    height: 64,
    panelType: "OLED",
    driverChip: "SH1106 / SSD1306",
    maxCharsPerLine: 10,
    visibleLines: 3,
    monochrome: true,
    aspectClass: "aspect-[2/1]",
    accentHex: "#38BDF8",
  },
  {
    id: "tft_20",
    name: "2.0 寸 TFT 彩屏",
    resolution: "320×240",
    width: 320,
    height: 240,
    panelType: "TFT",
    driverChip: "ST7789V",
    maxCharsPerLine: 14,
    visibleLines: 4,
    monochrome: false,
    aspectClass: "aspect-[4/3]",
    accentHex: "#F59E0B",
  },
  {
    id: "ips_28",
    name: "2.8 寸 IPS 横屏",
    resolution: "320×240",
    width: 320,
    height: 240,
    panelType: "IPS",
    driverChip: "ILI9341",
    maxCharsPerLine: 16,
    visibleLines: 5,
    monochrome: false,
    aspectClass: "aspect-[4/3]",
    accentHex: "#F59E0B",
  },
  {
    id: "ips_35",
    name: "3.5 寸 IPS 镜面屏",
    resolution: "480×320",
    width: 480,
    height: 320,
    panelType: "IPS",
    driverChip: "ST7796S",
    maxCharsPerLine: 20,
    visibleLines: 6,
    monochrome: false,
    aspectClass: "aspect-[3/2]",
    accentHex: "#F59E0B",
  },
];

export const DEFAULT_SETTINGS: DisplaySettings = {
  profileId: "ips_35",
  mirrorX: false,
  mirrorY: false,
  fontSize: 28,
  brightness: 92,
  highContrast: true,
  showGuideLine: true,
  showProgressBar: true,
  targetWpm: 195,
  autoSpeedEnabled: true,
  autoSpeedSensitivity: 0.72,
  autoPauseOnCue: true,
  subtitleOffsetY: 0,
  lineGap: 1.5,
  outlineHoldUntilCmd: true,
};

export const INITIAL_SCRIPTS: TeleprompterScript[] = [
  {
    id: "script-esp32-launch",
    title: "新品发布口播：口袋里的无线提词器",
    category: "产品发布",
    summary: "节奏明快，开头抓人，讲到续航与延迟数据时放慢重读。",
    recommendedWpm: 195,
    estimatedSeconds: 52,
    updatedAt: "2026-12-21",
    rawText: `大家好，今天带大家看一款只有名片大小的桌面提词器。
它没有复杂的连线，核心只有一块 ESP32-S3 和一片高对比度 IPS 屏幕。
你只需要在手机上点一下发送，整篇文稿就会通过蓝牙低功耗秒级同步到屏幕上。
更关键的是，它能听懂你的语速——当你讲快时它自动加速，当你讲到重点数据停顿时，它也会稳稳等你。
实测无线控制延迟低于 28 毫秒，满电连续拍摄可达 6.5 小时。
对于经常出镜做知识分享、探店或者新品测评的创作者来说，再也不用背台词，也不用担心眼神飘忽。
如果你也想搭一台自己的便携提词器，完整的硬件清单和开源固件我放在最后了。`,
    segments: [
      {
        id: "seg-1",
        text: "大家好，今天带大家看一款只有名片大小的桌面提词器。",
        speedFactor: 1.0,
        pauseAfterMs: 350,
        emphasis: "normal",
        highlights: [{ phrase: "名片大小", kind: "key", note: "重读" }],
      },
      {
        id: "seg-2",
        text: "它没有复杂的连线，核心只有一块 ESP32-S3 和一片高对比度 IPS 屏幕。",
        speedFactor: 0.95,
        pauseAfterMs: 350,
        emphasis: "normal",
        highlights: [
          { phrase: "ESP32-S3", kind: "key" },
          { phrase: "高对比度 IPS 屏幕", kind: "slow" },
        ],
      },
      {
        id: "seg-3",
        text: "你只需要在手机上点一下发送，整篇文稿就会通过蓝牙低功耗秒级同步到屏幕上。",
        speedFactor: 1.02,
        pauseAfterMs: 420,
        emphasis: "key",
        highlights: [{ phrase: "蓝牙低功耗秒级同步", kind: "key", note: "强调" }],
      },
      {
        id: "seg-4",
        text: "更关键的是，它能听懂你的语速——",
        speedFactor: 0.85,
        pauseAfterMs: 550,
        emphasis: "slow",
        highlights: [{ phrase: "听懂你的语速", kind: "pause", note: "微停半秒" }],
      },
      {
        id: "seg-5",
        text: "当你讲快时它自动加速，当你讲到重点数据停顿时，它也会稳稳等你。",
        speedFactor: 0.88,
        pauseAfterMs: 450,
        emphasis: "key",
        highlights: [
          { phrase: "自动加速", kind: "key" },
          { phrase: "稳稳等你", kind: "slow" },
        ],
      },
      {
        id: "seg-6",
        text: "实测无线控制延迟低于 28 毫秒，满电连续拍摄可达 6.5 小时。",
        speedFactor: 0.78,
        pauseAfterMs: 650,
        emphasis: "key",
        highlights: [
          { phrase: "低于 28 毫秒", kind: "number", note: "放慢" },
          { phrase: "6.5 小时", kind: "number", note: "重读" },
        ],
      },
      {
        id: "seg-7",
        text: "对于经常出镜做知识分享、探店或者新品测评的创作者来说，",
        speedFactor: 1.04,
        pauseAfterMs: 250,
        emphasis: "normal",
        highlights: [],
      },
      {
        id: "seg-8",
        text: "再也不用背台词，也不用担心眼神飘忽。",
        speedFactor: 0.9,
        pauseAfterMs: 500,
        emphasis: "slow",
        highlights: [{ phrase: "不用担心眼神飘忽", kind: "slow" }],
      },
      {
        id: "seg-9",
        text: "如果你也想搭一台自己的便携提词器，完整的硬件清单和开源固件我放在最后了。",
        speedFactor: 0.96,
        pauseAfterMs: 700,
        emphasis: "normal",
        highlights: [{ phrase: "开源固件", kind: "key" }],
      },
    ],
  },
  {
    id: "script-tech-review",
    title: "数码测评开场：三分钟讲透双模蓝牙",
    category: "数码测评",
    summary: "对比式开场，适合节奏紧凑的横屏口播。",
    recommendedWpm: 210,
    estimatedSeconds: 40,
    updatedAt: "2026-12-19",
    rawText: `同样是小屏外设，为什么有的蓝牙提词器会一顿一顿的，而有的却丝滑跟手？
秘诀其实就在分包策略和心跳控制上。
传统方案一次性把上千字塞进蓝牙特征值里，遇到默认 20 字节的 MTU 限制就直接丢包。
而我们把文稿拆成带序号的小包，实时播放只发 12 字节的控制帧，速度、高亮和位置毫秒级同步。`,
    segments: [
      {
        id: "tr-1",
        text: "同样是小屏外设，为什么有的蓝牙提词器会一顿一顿的，而有的却丝滑跟手？",
        speedFactor: 1.0,
        pauseAfterMs: 420,
        emphasis: "key",
        highlights: [{ phrase: "丝滑跟手", kind: "key" }],
      },
      {
        id: "tr-2",
        text: "秘诀其实就在分包策略和心跳控制上。",
        speedFactor: 0.85,
        pauseAfterMs: 500,
        emphasis: "slow",
        highlights: [{ phrase: "分包策略", kind: "slow" }, { phrase: "心跳控制", kind: "slow" }],
      },
      {
        id: "tr-3",
        text: "传统方案一次性把上千字塞进蓝牙特征值里，遇到默认 20 字节的 MTU 限制就直接丢包。",
        speedFactor: 0.95,
        pauseAfterMs: 400,
        emphasis: "normal",
        highlights: [{ phrase: "20 字节", kind: "number" }],
      },
      {
        id: "tr-4",
        text: "而我们把文稿拆成带序号的小包，实时播放只发 12 字节的控制帧，速度、高亮和位置毫秒级同步。",
        speedFactor: 0.86,
        pauseAfterMs: 650,
        emphasis: "key",
        highlights: [
          { phrase: "12 字节", kind: "number" },
          { phrase: "毫秒级同步", kind: "key" },
        ],
      },
    ],
  },
  {
    id: "script-live-sales",
    title: "直播脚本：30 秒亮点速推模板",
    category: "直播带货",
    summary: "强重点提示，在价格与福利段落放慢并短停顿。",
    recommendedWpm: 225,
    estimatedSeconds: 28,
    updatedAt: "2026-12-16",
    rawText: `刚进直播间的朋友先停一秒，看我手边这台镜面提词屏。
不用架电脑，不用下载复杂驱动，手机打开网页点连接就能直接推词。
今天直播间首发套装，包含主机、分光镜和热靴支架，直降 120 元，仅限前 50 单！`,
    segments: [
      {
        id: "ls-1",
        text: "刚进直播间的朋友先停一秒，看我手边这台镜面提词屏。",
        speedFactor: 1.05,
        pauseAfterMs: 300,
        emphasis: "normal",
        highlights: [{ phrase: "先停一秒", kind: "pause" }],
      },
      {
        id: "ls-2",
        text: "不用架电脑，不用下载复杂驱动，手机打开网页点连接就能直接推词。",
        speedFactor: 1.0,
        pauseAfterMs: 380,
        emphasis: "key",
        highlights: [{ phrase: "点连接就能直接推词", kind: "key" }],
      },
      {
        id: "ls-3",
        text: "今天直播间首发套装，包含主机、分光镜和热靴支架，",
        speedFactor: 0.94,
        pauseAfterMs: 350,
        emphasis: "normal",
        highlights: [],
      },
      {
        id: "ls-4",
        text: "直降 120 元，仅限前 50 单！",
        speedFactor: 0.72,
        pauseAfterMs: 850,
        emphasis: "key",
        highlights: [
          { phrase: "直降 120 元", kind: "number", note: "重点放慢" },
          { phrase: "前 50 单", kind: "number", note: "重读" },
        ],
      },
    ],
  },
  {
    id: "script-outline-keynote",
    title: "大纲提词：脱口秀/评测自由发挥模板",
    category: "大纲提词",
    mode: "outline",
    summary: "仅展示核心要点与关键词，讲完一段说出“下一条”或“上一条”即可同步滚动切屏。",
    recommendedWpm: 190,
    estimatedSeconds: 90,
    updatedAt: "2026-12-21",
    rawText: `开场钩子：先抛出拍摄忘词、眼神乱飘的痛点，展示名片大小的 ESP32 提词器。
硬件核心：ESP32-S3 + 3.5寸 IPS 镜面屏，无需电脑，手机蓝牙低功耗直连。
AI 智能节拍：支持逐字稿跟读与大纲提词双模式，说出“下一条 / 上一条”就能同步切换要点。
实测数据收尾：蓝牙延迟低于 28 毫秒，满电续航 6.5 小时，引导点赞领取开源固件。`,
    segments: [
      {
        id: "ol-1",
        outlineTitle: "01. 痛点开场与产品亮相",
        bulletPoints: ["忘词反复 NG / 眼神飘忽", "名片大小 · 桌面无线放置"],
        text: "痛点开场：拍摄忘词 NG，亮出名片大小的 ESP32 便携提词器。",
        speedFactor: 1.0,
        pauseAfterMs: 500,
        emphasis: "key",
        highlights: [{ phrase: "名片大小", kind: "key", note: "举起展示" }],
      },
      {
        id: "ol-2",
        outlineTitle: "02. 硬件架构与蓝牙直连",
        bulletPoints: ["ESP32-S3 + 3.5 寸 IPS 屏", "手机发稿 · BLE 分包零丢包"],
        text: "硬件架构：ESP32-S3 搭配 IPS 屏，手机蓝牙低功耗秒级推送文稿。",
        speedFactor: 0.95,
        pauseAfterMs: 500,
        emphasis: "normal",
        highlights: [{ phrase: "ESP32-S3", kind: "key" }],
      },
      {
        id: "ol-3",
        outlineTitle: "03. 大纲语音切条与自动调速",
        bulletPoints: ["说「下一条 / 上一条」翻页", "重点放慢 · 停顿自动等待"],
        text: "语音控屏：说出“下一条”或“上一条”同步翻页，遇到重点自动降速。",
        speedFactor: 0.88,
        pauseAfterMs: 600,
        emphasis: "slow",
        highlights: [
          { phrase: "下一条", kind: "key" },
          { phrase: "上一条", kind: "key" },
        ],
      },
      {
        id: "ol-4",
        outlineTitle: "04. 关键数据与行动号召",
        bulletPoints: ["延迟 < 28ms · 续航 6.5 小时", "评论区领开源固件与接线图"],
        text: "实测延迟低于 28 毫秒，满电续航 6.5 小时，开源固件放评论区。",
        speedFactor: 0.8,
        pauseAfterMs: 700,
        emphasis: "key",
        highlights: [
          { phrase: "28 毫秒", kind: "number", note: "放慢重读" },
          { phrase: "6.5 小时", kind: "number" },
        ],
      },
    ],
  },
];

export function splitRawTextToSegments(rawText: string, maxCharsPerLine: number) {
  const cleanLines = rawText
    .split(/\n+/)
    .flatMap((paragraph) => {
      const trimmed = paragraph.trim();
      if (!trimmed) return [];
      const sentences = trimmed.match(/[^。！？；!?;]+[。！？；!?;]?/g) || [trimmed];
      return sentences.map((s) => s.trim()).filter(Boolean);
    });

  const targetLen = Math.max(12, maxCharsPerLine * 2);
  const result: string[] = [];

  for (const line of cleanLines) {
    if (line.length <= targetLen) {
      result.push(line);
    } else {
      const clauses = line.match(/[^，、：,:]+[，、：,:]?/g) || [line];
      let buf = "";
      for (const clause of clauses) {
        if ((buf + clause).length > targetLen && buf.length > 0) {
          result.push(buf.trim());
          buf = clause;
        } else {
          buf += clause;
        }
      }
      if (buf.trim()) result.push(buf.trim());
    }
  }

  return result;
}
