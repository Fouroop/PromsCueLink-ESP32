import { ScriptSegment, VoiceAction } from "../types";

/**
 * Strip punctuation and spaces for resilient fuzzy Chinese speech matching.
 */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s，。！？；：、“”‘’（）()《》【】\[\]—\-·.,!?;:'"]/g, "");
}

/**
 * Compute fuzzy character/bigram overlap score between spoken transcript and candidate segment.
 */
export function scoreSegmentMatch(transcript: string, candidate: string): number {
  const spoke = normalizeForMatch(transcript);
  const target = normalizeForMatch(candidate);
  if (!spoke || !target) return 0;

  // Favor recent tail of the live recognition transcript
  const tail = spoke.slice(-Math.max(12, target.length + 6));

  let charHits = 0;
  for (const ch of tail) {
    if (target.includes(ch)) charHits += 1;
  }
  const charRecall = charHits / Math.max(1, Math.min(tail.length, target.length));

  // Bigram overlap for stronger Chinese phrase localization
  let bigramHits = 0;
  let bigramTotal = 0;
  for (let i = 0; i < tail.length - 1; i += 1) {
    const bg = tail.slice(i, i + 2);
    bigramTotal += 1;
    if (target.includes(bg)) bigramHits += 1;
  }
  const bigramScore = bigramTotal > 0 ? bigramHits / bigramTotal : 0;

  return Math.min(1, charRecall * 0.45 + bigramScore * 0.65);
}

/**
 * Locate the best matching segment near currentIndex to avoid false jumps.
 */
export function matchSpokenSegment(
  transcript: string,
  segments: ScriptSegment[],
  currentIndex: number
): { index: number; confidence: number; action: VoiceAction } {
  if (segments.length === 0) {
    return { index: 0, confidence: 0, action: "idle" };
  }

  const start = Math.max(0, currentIndex - 1);
  const end = Math.min(segments.length - 1, currentIndex + 4);

  let bestIndex = currentIndex;
  let bestScore = 0;

  for (let i = start; i <= end; i += 1) {
    const rawScore = scoreSegmentMatch(transcript, segments[i].text);
    // Gentle forward continuity bias so repetitive words don't snap backwards
    const distance = i - currentIndex;
    const bias = distance === 0 ? 0.08 : distance === 1 ? 0.06 : 0;
    const finalScore = rawScore + bias;
    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestIndex = i;
    }
  }

  const confidence = Math.min(1, bestScore);
  let action: VoiceAction = "steady";
  if (confidence < 0.25) {
    action = "hold";
  } else if (bestIndex > currentIndex) {
    action = "fast";
  } else if (segments[bestIndex]?.emphasis === "slow" || segments[bestIndex]?.highlights.some((h) => h.kind === "slow")) {
    action = "slow";
  }

  return { index: bestIndex, confidence, action };
}

/**
 * Smooth EMA speed controller computing optimal teleprompter scroll factor.
 */
export function computeAutoSpeed(params: {
  currentSpeed: number;
  targetWpm: number;
  measuredWpm: number;
  segment: ScriptSegment | undefined;
  sensitivity: number;
  voiceAction: VoiceAction;
  autoSpeedEnabled: boolean;
}): number {
  const { currentSpeed, targetWpm, measuredWpm, segment, sensitivity, voiceAction, autoSpeedEnabled } = params;
  const segFactor = segment?.speedFactor ?? 1.0;

  if (!autoSpeedEnabled) {
    return segFactor;
  }

  let ratio = measuredWpm > 40 ? measuredWpm / Math.max(90, targetWpm) : 1.0;
  ratio = Math.max(0.55, Math.min(1.55, ratio));

  let desired = segFactor * (1 + (ratio - 1) * sensitivity);

  if (voiceAction === "fast") desired *= 1.18;
  if (voiceAction === "slow") desired *= 0.84;
  if (voiceAction === "hold") desired *= 0.45;

  desired = Math.max(0.35, Math.min(1.85, desired));

  // Smooth exponential filter to prevent jitter on ESP32 display
  return currentSpeed + (desired - currentSpeed) * 0.22;
}

export type VoiceCommandType = "next" | "prev" | "pause" | "resume" | "restart";

export interface VoiceCommandMatch {
  command: VoiceCommandType;
  matchedPhrase: string;
  label: string;
}

const VOICE_COMMAND_RULES: Array<{
  command: VoiceCommandType;
  label: string;
  patterns: string[];
}> = [
  {
    command: "next",
    label: "下一条",
    patterns: ["下一条", "下一句", "下一个", "下条", "下句", "下一页", "下一段", "切下一条", "跳过这条", "next"],
  },
  {
    command: "prev",
    label: "上一条",
    patterns: ["上一条", "上一句", "上一个", "上条", "上句", "上一页", "上一段", "返回上一条", "previous"],
  },
  {
    command: "pause",
    label: "暂停滚动",
    patterns: ["暂停滚动", "暂停提词", "先暂停"],
  },
  {
    command: "resume",
    label: "继续滚动",
    patterns: ["继续滚动", "开始滚动", "继续提词"],
  },
  {
    command: "restart",
    label: "回到开头",
    patterns: ["回到开头", "从头开始"],
  },
];

/**
 * Inspect the recent tail of spoken transcript for navigation commands like "下一条" / "上一条".
 */
export function detectVoiceCommand(transcript: string): VoiceCommandMatch | null {
  const cleaned = normalizeForMatch(transcript);
  if (!cleaned) return null;

  // Focus on the newest 14 normalized characters so old commands don't re-trigger
  const tail = cleaned.slice(-14);

  let best: { match: VoiceCommandMatch; pos: number } | null = null;
  for (const rule of VOICE_COMMAND_RULES) {
    for (const phrase of rule.patterns) {
      const idx = tail.lastIndexOf(phrase);
      if (idx !== -1) {
        if (!best || idx + phrase.length > best.pos) {
          best = {
            pos: idx + phrase.length,
            match: {
              command: rule.command,
              matchedPhrase: phrase,
              label: rule.label,
            },
          };
        }
      }
    }
  }

  return best ? best.match : null;
}

