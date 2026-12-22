export type HighlightKind = "key" | "number" | "pause" | "slow";

export interface HighlightRange {
  phrase: string;
  kind: HighlightKind;
  note?: string;
}

export type PromptMode = "script" | "outline";

export interface ScriptSegment {
  id: string;
  text: string;
  outlineTitle?: string;
  bulletPoints?: string[];
  speedFactor: number;
  pauseAfterMs: number;
  emphasis: "normal" | "key" | "slow";
  highlights: HighlightRange[];
}

export interface TeleprompterScript {
  id: string;
  title: string;
  category: string;
  mode?: PromptMode;
  summary: string;
  rawText: string;
  recommendedWpm: number;
  estimatedSeconds: number;
  segments: ScriptSegment[];
  updatedAt: string;
}

export type DisplayProfileId = "oled_13" | "tft_20" | "ips_28" | "ips_35";

export interface DisplayProfile {
  id: DisplayProfileId;
  name: string;
  resolution: string;
  width: number;
  height: number;
  panelType: "OLED" | "TFT" | "IPS";
  driverChip: string;
  maxCharsPerLine: number;
  visibleLines: number;
  monochrome: boolean;
  aspectClass: string;
  accentHex: string;
}

export type BleConnectionMode = "disconnected" | "connecting" | "connected" | "simulated";

export interface BlePacketLog {
  id: string;
  timestamp: string;
  direction: "TX" | "RX";
  command: string;
  bytes: number;
  payload: string;
  status: "ok" | "queued" | "error";
}

export interface DisplaySettings {
  profileId: DisplayProfileId;
  mirrorX: boolean;
  mirrorY: boolean;
  fontSize: number;
  brightness: number;
  highContrast: boolean;
  showGuideLine: boolean;
  showProgressBar: boolean;
  targetWpm: number;
  autoSpeedEnabled: boolean;
  autoSpeedSensitivity: number;
  autoPauseOnCue: boolean;
  subtitleOffsetY: number;
  lineGap: number;
  outlineHoldUntilCmd: boolean;
}

export type NavTab = "prompter" | "editor" | "bluetooth" | "firmware";

export type VoiceAction = "idle" | "hold" | "slow" | "steady" | "fast" | "next_cmd" | "prev_cmd";

export interface VoiceTelemetry {
  listening: boolean;
  simulating: boolean;
  transcript: string;
  measuredWpm: number;
  effectiveSpeed: number;
  confidence: number;
  action: VoiceAction;
  micLevel: number;
  usingFallbackAudio: boolean;
  aiStatus: string;
  lastCommand?: string;
}
