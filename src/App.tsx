import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bluetooth,
  Clock,
  FileText,
  FlipHorizontal2,
  Gauge,
  Mic,
  MicOff,
  Monitor,
  MoveVertical,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
} from "lucide-react";
import {
  DEFAULT_SETTINGS,
  DISPLAY_PROFILES,
  INITIAL_SCRIPTS,
  splitRawTextToSegments,
} from "./data/presets";
import {
  BleConnectionMode,
  BlePacketLog,
  DisplaySettings,
  HighlightKind,
  NavTab,
  ScriptSegment,
  TeleprompterScript,
  VoiceAction,
  VoiceTelemetry,
} from "./types";
import { bleClient } from "./lib/bleService";
import {
  computeAutoSpeed,
  detectVoiceCommand,
  matchSpokenSegment,
  VoiceCommandType,
} from "./lib/speechEngine";
import { Esp32ScreenPreview } from "./components/Esp32ScreenPreview";
import { ScriptEditorPanel } from "./components/ScriptEditorPanel";
import { BluetoothPanel } from "./components/BluetoothPanel";
import { FirmwarePanel } from "./components/FirmwarePanel";

const STORAGE_SCRIPTS_KEY = "cuelink.esp32.scripts.v1";
const STORAGE_SETTINGS_KEY = "cuelink.esp32.settings.v1";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function loadScripts(): TeleprompterScript[] {
  try {
    const raw = localStorage.getItem(STORAGE_SCRIPTS_KEY);
    if (!raw) return INITIAL_SCRIPTS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore storage errors
  }
  return INITIAL_SCRIPTS;
}

function loadSettings(): DisplaySettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const ACTION_LABEL: Record<VoiceAction, string> = {
  idle: "待命",
  hold: "等待停顿",
  slow: "重点放慢",
  steady: "稳定跟进",
  fast: "加速追随",
  next_cmd: "指令 · 下一条",
  prev_cmd: "指令 · 上一条",
};

function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("prompter");
  const [scripts, setScripts] = useState<TeleprompterScript[]>(loadScripts);
  const [activeScriptId, setActiveScriptId] = useState<string>(() => loadScripts()[0]?.id || INITIAL_SCRIPTS[0].id);
  const [settings, setSettings] = useState<DisplaySettings>(loadSettings);

  // Playback state
  const [playing, setPlaying] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [segmentProgress, setSegmentProgress] = useState(0);
  const [pauseCountdownMs, setPauseCountdownMs] = useState(0);

  // Bluetooth state
  const [bleMode, setBleMode] = useState<BleConnectionMode>("disconnected");
  const [deviceName, setDeviceName] = useState("");
  const [bleError, setBleError] = useState<string | null>(null);
  const [mtuBytes, setMtuBytes] = useState(120);
  const [packetLogs, setPacketLogs] = useState<BlePacketLog[]>([]);
  const [syncProgress, setSyncProgress] = useState<{ current: number; total: number } | null>(null);

  // AI & toast feedback
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Live voice detection telemetry
  const [voice, setVoice] = useState<VoiceTelemetry>({
    listening: false,
    simulating: false,
    transcript: "",
    measuredWpm: 0,
    effectiveSpeed: 1.0,
    confidence: 0,
    action: "idle",
    micLevel: 0,
    usingFallbackAudio: false,
    aiStatus: "",
  });

  const activeScript = useMemo(
    () => scripts.find((s) => s.id === activeScriptId) || scripts[0] || INITIAL_SCRIPTS[0],
    [scripts, activeScriptId]
  );

  const profile = useMemo(
    () => DISPLAY_PROFILES.find((p) => p.id === settings.profileId) || DISPLAY_PROFILES[3],
    [settings.profileId]
  );

  const currentSeg = activeScript.segments[currentIndex];
  const bleSupported = bleClient.isWebBluetoothSupported();

  // Refs for RAF loop and Speech API
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const lastBleCtrlRef = useRef<number>(0);
  const pauseTimerRef = useRef<number>(0);
  const currentIndexRef = useRef(currentIndex);
  const segmentProgressRef = useRef(segmentProgress);
  const effectiveSpeedRef = useRef(voice.effectiveSpeed);
  const playingRef = useRef(playing);
  const voiceRef = useRef(voice);
  const settingsRef = useRef(settings);
  const segmentsRef = useRef(activeScript.segments);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const charTimestampsRef = useRef<Array<{ t: number; chars: number }>>([]);
  const lastAiMatchTimeRef = useRef<number>(0);
  const lastVoiceCmdRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const commandBadgeTimerRef = useRef<number | null>(null);
  const scriptModeRef = useRef(activeScript.mode || "script");
  scriptModeRef.current = activeScript.mode || "script";

  currentIndexRef.current = currentIndex;
  segmentProgressRef.current = segmentProgress;
  effectiveSpeedRef.current = voice.effectiveSpeed;
  playingRef.current = playing;
  voiceRef.current = voice;
  settingsRef.current = settings;
  segmentsRef.current = activeScript.segments;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Persist scripts and settings
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SCRIPTS_KEY, JSON.stringify(scripts));
    } catch {
      // ignore quota errors
    }
  }, [scripts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  // Wire BLE callbacks
  useEffect(() => {
    bleClient.setCallbacks({
      onLog: (entry) => {
        setPacketLogs((prev) => [entry, ...prev].slice(0, 120));
      },
      onDisconnect: () => {
        setBleMode("disconnected");
        setDeviceName("");
        showToast("ESP32 蓝牙连接已断开");
      },
      onDeviceMessage: (msg) => {
        if (msg.includes("ack")) {
          showToast("ESP32 已确认接收文稿");
        }
      },
    });
  }, [showToast]);

  const lastOffsetBleRef = useRef<number>(0);

  const sendLiveControl = useCallback(
    (override?: Partial<{ playing: boolean; index: number; progress: number; speed: number; offsetY: number }>) => {
      if (bleMode !== "connected" && bleMode !== "simulated") return;
      const p = override?.playing ?? playingRef.current;
      const i = override?.index ?? currentIndexRef.current;
      const r = override?.progress ?? segmentProgressRef.current;
      const v = override?.speed ?? effectiveSpeedRef.current;
      const yo = override?.offsetY ?? settingsRef.current.subtitleOffsetY;
      void bleClient.sendControl({
        playing: p,
        index: i,
        progress: r,
        speed: v,
        wpm: settingsRef.current.targetWpm * v,
        offsetY: yo,
      });
    },
    [bleMode]
  );

  // Smooth manual subtitle Y-offset updater (throttles BLE frames to ~22Hz so drag never floods UART)
  const handleOffsetYChange = useCallback(
    (nextOffsetY: number, forceSend = false) => {
      const clamped = Math.max(-120, Math.min(120, Math.round(nextOffsetY)));
      setSettings((prev) => (prev.subtitleOffsetY === clamped ? prev : { ...prev, subtitleOffsetY: clamped }));
      const now = performance.now();
      if (forceSend || now - lastOffsetBleRef.current >= 45) {
        lastOffsetBleRef.current = now;
        sendLiveControl({ offsetY: clamped });
      }
    },
    [sendLiveControl]
  );

  // Stop voice recognition & mic stream cleanly
  const stopVoiceCapture = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((tr) => tr.stop());
      audioStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    charTimestampsRef.current = [];
    setVoice((prev) => ({
      ...prev,
      listening: false,
      micLevel: 0,
      action: prev.simulating ? prev.action : "idle",
      usingFallbackAudio: false,
    }));
  }, []);

  // Optional Gemini semantic alignment for noisy or paraphrased live speech
  const requestAiSpeechCheck = useCallback(
    async (transcriptText: string) => {
      const now = Date.now();
      if (now - lastAiMatchTimeRef.current < 3200) return;
      lastAiMatchTimeRef.current = now;
      try {
        const res = await fetch("/api/ai/detect-speech", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: transcriptText,
            currentIndex: currentIndexRef.current,
            segments: segmentsRef.current.map((s) => ({ text: s.text })),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          matchedIndex: number;
          confidence: number;
          speedAction: VoiceAction;
          reason: string;
        };
        if (data.confidence >= 0.6) {
          setCurrentIndex(data.matchedIndex);
          setVoice((prev) => ({
            ...prev,
            confidence: Math.max(prev.confidence, data.confidence),
            action: data.speedAction,
            aiStatus: data.reason,
          }));
        }
      } catch {
        // non-blocking AI semantic hint
      }
    },
    []
  );

  // Start real browser voice detection (Web Speech API zh-CN + mic volume fallback)
  const startVoiceCapture = useCallback(async () => {
    setVoice((prev) => ({ ...prev, simulating: false, aiStatus: "" }));

    // Open mic level meter for real-time visual feedback
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);

      const sampleMic = () => {
        if (!audioStreamRef.current) return;
        analyser.getByteFrequencyData(bins);
        let sum = 0;
        for (let i = 0; i < bins.length; i += 1) sum += bins[i];
        const avg = sum / bins.length / 255;
        const level = Math.min(1, avg * 2.6);
        setVoice((prev) => (prev.listening ? { ...prev, micLevel: level } : prev));
        requestAnimationFrame(sampleMic);
      };
      requestAnimationFrame(sampleMic);
    } catch {
      showToast("未获取到麦克风权限，可点击“演练模拟”体验自动滚动");
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechCtor) {
      setVoice((prev) => ({
        ...prev,
        listening: true,
        usingFallbackAudio: true,
        action: "steady",
        aiStatus: "当前浏览器无语音转写引擎，已切换为音量节奏检测模式",
      }));
      setPlaying(true);
      return;
    }

    const rec = new SpeechCtor();
    rec.lang = "zh-CN";
    rec.continuous = true;
    rec.interimResults = true;

    const executeVoiceCommand = (command: VoiceCommandType, label: string) => {
      const segs = segmentsRef.current;
      if (segs.length === 0) return;

      if (command === "next") {
        const nextIdx = Math.min(segs.length - 1, currentIndexRef.current + 1);
        setCurrentIndex(nextIdx);
        setSegmentProgress(0);
        pauseTimerRef.current = 0;
        setPauseCountdownMs(0);
        sendLiveControl({ index: nextIdx, progress: 0 });
        setVoice((prev) => ({ ...prev, action: "next_cmd", lastCommand: label }));
        showToast(`语音指令：${label} → 第 ${nextIdx + 1}/${segs.length} 条`);
      } else if (command === "prev") {
        const prevIdx = Math.max(0, currentIndexRef.current - 1);
        setCurrentIndex(prevIdx);
        setSegmentProgress(0);
        pauseTimerRef.current = 0;
        setPauseCountdownMs(0);
        sendLiveControl({ index: prevIdx, progress: 0 });
        setVoice((prev) => ({ ...prev, action: "prev_cmd", lastCommand: label }));
        showToast(`语音指令：${label} → 第 ${prevIdx + 1}/${segs.length} 条`);
      } else if (command === "pause") {
        setPlaying(false);
        sendLiveControl({ playing: false });
        setVoice((prev) => ({ ...prev, action: "hold", lastCommand: label }));
        showToast("语音指令：暂停滚动");
      } else if (command === "resume") {
        setPlaying(true);
        sendLiveControl({ playing: true });
        setVoice((prev) => ({ ...prev, action: "steady", lastCommand: label }));
        showToast("语音指令：继续滚动");
      } else if (command === "restart") {
        setCurrentIndex(0);
        setSegmentProgress(0);
        pauseTimerRef.current = 0;
        setPauseCountdownMs(0);
        sendLiveControl({ index: 0, progress: 0 });
        setVoice((prev) => ({ ...prev, action: "prev_cmd", lastCommand: label }));
        showToast("语音指令：回到开头");
      }

      if (commandBadgeTimerRef.current) {
        window.clearTimeout(commandBadgeTimerRef.current);
      }
      commandBadgeTimerRef.current = window.setTimeout(() => {
        setVoice((prev) => ({ ...prev, lastCommand: undefined }));
      }, 2200);
    };

    rec.onresult = (ev) => {
      let latestText = "";
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        latestText += ev.results[i][0].transcript;
      }
      const cleaned = latestText.trim();
      if (!cleaned) return;

      const now = Date.now();
      const cmdMatch = detectVoiceCommand(cleaned);
      if (cmdMatch) {
        const key = `${cmdMatch.command}:${cmdMatch.matchedPhrase}`;
        const isDuplicate =
          lastVoiceCmdRef.current.key === key && now - lastVoiceCmdRef.current.at < 1500;
        if (!isDuplicate && now - lastVoiceCmdRef.current.at > 950) {
          lastVoiceCmdRef.current = { key, at: now };
          executeVoiceCommand(cmdMatch.command, cmdMatch.label);
          setVoice((prev) => ({ ...prev, transcript: cleaned.slice(-60) }));
          return;
        }
      }

      charTimestampsRef.current.push({ t: now, chars: cleaned.replace(/\s+/g, "").length });
      charTimestampsRef.current = charTimestampsRef.current.filter((p) => now - p.t < 8000);

      let measuredWpm = settingsRef.current.targetWpm;
      if (charTimestampsRef.current.length >= 2) {
        const first = charTimestampsRef.current[0];
        const last = charTimestampsRef.current[charTimestampsRef.current.length - 1];
        const elapsedMin = Math.max(0.08, (last.t - first.t) / 60000);
        const charSum = charTimestampsRef.current.reduce((acc, item) => acc + Math.min(8, item.chars), 0);
        measuredWpm = Math.max(60, Math.min(340, Math.round(charSum / elapsedMin)));
      }

      const match = matchSpokenSegment(cleaned, segmentsRef.current, currentIndexRef.current);
      const nextSeg = segmentsRef.current[match.index];
      const nextSpeed = computeAutoSpeed({
        currentSpeed: effectiveSpeedRef.current,
        targetWpm: settingsRef.current.targetWpm,
        measuredWpm,
        segment: nextSeg,
        sensitivity: settingsRef.current.autoSpeedSensitivity,
        voiceAction: match.action,
        autoSpeedEnabled: settingsRef.current.autoSpeedEnabled,
      });

      const isOutlineWait =
        scriptModeRef.current === "outline" && settingsRef.current.outlineHoldUntilCmd;

      if (!isOutlineWait && match.confidence >= 0.42 && match.index !== currentIndexRef.current) {
        setCurrentIndex(match.index);
        setSegmentProgress(0.15);
        pauseTimerRef.current = 0;
        setPauseCountdownMs(0);
        sendLiveControl({ index: match.index, progress: 0.15, speed: nextSpeed });
      }

      setVoice((prev) => ({
        ...prev,
        transcript: cleaned.slice(-60),
        measuredWpm,
        effectiveSpeed: nextSpeed,
        confidence: match.confidence,
        action: match.action,
      }));

      if (!isOutlineWait && match.confidence < 0.45 && cleaned.length >= 6) {
        void requestAiSpeechCheck(cleaned);
      }
    };

    rec.onerror = () => {
      setVoice((prev) => ({
        ...prev,
        usingFallbackAudio: true,
        aiStatus: "语音识别暂时波动，已保留音量检测",
      }));
    };

    rec.onend = () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.start();
        } catch {
          // ignore restart error
        }
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // ignore double-start
    }

    setVoice((prev) => ({
      ...prev,
      listening: true,
      usingFallbackAudio: false,
      action: "steady",
      aiStatus: "实时中文语音跟踪已开启",
    }));
    setPlaying(true);
  }, [requestAiSpeechCheck, showToast]);

  const toggleVoiceDetection = () => {
    if (voice.listening) {
      stopVoiceCapture();
      setPlaying(false);
    } else {
      void startVoiceCapture();
    }
  };

  const toggleSimulation = () => {
    if (voice.simulating) {
      setVoice((prev) => ({
        ...prev,
        simulating: false,
        action: "idle",
        micLevel: 0,
        aiStatus: "",
      }));
      setPlaying(false);
      return;
    }
    stopVoiceCapture();
    setVoice((prev) => ({
      ...prev,
      simulating: true,
      action: "steady",
      aiStatus: "演练模拟中：自动随重点标注降速与停顿",
    }));
    setPlaying(true);
    showToast("已开启演讲演练模式（模拟语音节奏与自动调速）");
  };

  // Cleanup mic on unmount
  useEffect(() => {
    return () => {
      stopVoiceCapture();
    };
  }, [stopVoiceCapture]);

  // Smooth scrolling & auto-speed animation loop
  useEffect(() => {
    if (!playing || activeScript.segments.length === 0) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastFrameRef.current = 0;
      return;
    }

    const tick = (now: number) => {
      if (!lastFrameRef.current) {
        lastFrameRef.current = now;
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const dtMs = Math.min(80, now - lastFrameRef.current);
      lastFrameRef.current = now;

      // Handle auto-pause countdown on cue points
      if (pauseTimerRef.current > 0) {
        pauseTimerRef.current = Math.max(0, pauseTimerRef.current - dtMs);
        setPauseCountdownMs(pauseTimerRef.current);
        if (voiceRef.current.simulating) {
          setVoice((prev) => ({ ...prev, action: "hold", micLevel: 0.08 }));
        }
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const segs = segmentsRef.current;
      const idx = currentIndexRef.current;
      const seg = segs[idx];
      if (!seg) {
        setPlaying(false);
        return;
      }

      // Simulate realistic speaker cadence during Demo Mode
      let effSpeed = seg.speedFactor;
      if (voiceRef.current.simulating) {
        const wave = Math.sin(now / 1400) * 0.14;
        const simWpm = Math.round(settingsRef.current.targetWpm * (seg.speedFactor + wave));
        const action: VoiceAction =
          seg.emphasis === "slow" || seg.highlights.some((h) => h.kind === "slow")
            ? "slow"
            : seg.speedFactor > 1.02
            ? "fast"
            : "steady";
        effSpeed = computeAutoSpeed({
          currentSpeed: effectiveSpeedRef.current,
          targetWpm: settingsRef.current.targetWpm,
          measuredWpm: simWpm,
          segment: seg,
          sensitivity: settingsRef.current.autoSpeedSensitivity,
          voiceAction: action,
          autoSpeedEnabled: settingsRef.current.autoSpeedEnabled,
        });
        const shownChars = Math.max(1, Math.round(seg.text.length * segmentProgressRef.current));
        setVoice((prev) => ({
          ...prev,
          measuredWpm: simWpm,
          effectiveSpeed: effSpeed,
          confidence: 0.88 + Math.sin(now / 900) * 0.08,
          action,
          micLevel: 0.32 + Math.abs(Math.sin(now / 190)) * 0.45,
          transcript: seg.text.slice(0, shownChars),
        }));
      } else if (voiceRef.current.listening && settingsRef.current.autoSpeedEnabled) {
        effSpeed = effectiveSpeedRef.current;
      } else {
        setVoice((prev) => (Math.abs(prev.effectiveSpeed - seg.speedFactor) > 0.02 ? { ...prev, effectiveSpeed: seg.speedFactor } : prev));
      }

      const charCount = Math.max(8, seg.text.replace(/\s+/g, "").length);
      const effectiveWpm = Math.max(65, settingsRef.current.targetWpm * effSpeed);
      const segDurationMs = (charCount / effectiveWpm) * 60000;
      const isOutlineWait =
        scriptModeRef.current === "outline" && settingsRef.current.outlineHoldUntilCmd;

      if (isOutlineWait) {
        // Outline mode waits on current bullet until speaker says "下一条" / "上一条" or taps skip
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const nextProgress = segmentProgressRef.current + dtMs / segDurationMs;

      if (nextProgress >= 1) {
        if (idx + 1 < segs.length) {
          const shouldPause =
            settingsRef.current.autoPauseOnCue &&
            (seg.pauseAfterMs >= 400 || seg.highlights.some((h) => h.kind === "pause"));
          if (shouldPause && seg.pauseAfterMs > 0) {
            pauseTimerRef.current = seg.pauseAfterMs;
            setPauseCountdownMs(seg.pauseAfterMs);
          }
          setCurrentIndex(idx + 1);
          setSegmentProgress(0);
          sendLiveControl({ playing: true, index: idx + 1, progress: 0, speed: effSpeed });
        } else {
          setSegmentProgress(1);
          setPlaying(false);
          setVoice((prev) => ({ ...prev, simulating: false, action: "idle", micLevel: 0 }));
          sendLiveControl({ playing: false, index: idx, progress: 1, speed: effSpeed });
          showToast("文稿已播报完毕");
          return;
        }
      } else {
        setSegmentProgress(nextProgress);
        if (now - lastBleCtrlRef.current > 220) {
          lastBleCtrlRef.current = now;
          sendLiveControl({ playing: true, index: idx, progress: nextProgress, speed: effSpeed });
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, activeScript.segments.length, sendLiveControl, showToast]);

  // Spacebar play/pause shortcut when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((prev) => {
          const next = !prev;
          sendLiveControl({ playing: next });
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sendLiveControl]);

  // Bluetooth handlers
  const handleConnectReal = async () => {
    setBleError(null);
    setBleMode("connecting");
    try {
      const name = await bleClient.connectReal();
      setDeviceName(name);
      setBleMode("connected");
      await bleClient.sendConfig(profile, settings);
      showToast(`已连接 ${name}`);
    } catch (err) {
      setBleMode("disconnected");
      const msg = err instanceof Error ? err.message : "蓝牙配对已取消或失败";
      setBleError(msg);
      showToast(msg);
    }
  };

  const handleConnectSimulated = () => {
    setBleError(null);
    const name = bleClient.connectSimulated();
    setDeviceName(name);
    setBleMode("simulated");
    void bleClient.sendConfig(profile, settings);
    showToast("已连接虚拟 ESP32-S3 屏幕，可实时发送文稿与指令");
  };

  const handleDisconnect = () => {
    bleClient.disconnect();
    setBleMode("disconnected");
    setDeviceName("");
    showToast("已断开 ESP32 连接");
  };

  const handleChangeMtu = (bytes: number) => {
    setMtuBytes(bytes);
    bleClient.setMtuChunkBytes(bytes);
  };

  const handleUpdateSettings = (patch: Partial<DisplaySettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (bleMode === "connected" || bleMode === "simulated") {
        const nextProfile = DISPLAY_PROFILES.find((p) => p.id === next.profileId) || profile;
        void bleClient.sendConfig(nextProfile, next);
      }
      return next;
    });
  };

  const handlePushToEsp32 = async () => {
    if (bleMode === "disconnected") {
      // Automatically offer seamless simulation connection so mobile users see live sync immediately
      handleConnectSimulated();
    }
    setSyncProgress({ current: 0, total: activeScript.segments.length });
    const result = await bleClient.sendScript(activeScript, profile, settings, (current, total) => {
      setSyncProgress({ current, total });
    });
    setSyncProgress(null);
    showToast(`已同步 ${result.packets} 包（${result.bytes} 字节）到 ESP32`);
  };

  // Script CRUD & AI Analysis
  const handleSelectScript = (id: string) => {
    setActiveScriptId(id);
    setCurrentIndex(0);
    setSegmentProgress(0);
    setPlaying(false);
    setAiError(null);
  };

  const handleCreateScript = () => {
    const id = `script-${Date.now()}`;
    const newScript: TeleprompterScript = {
      id,
      title: "新建口播文稿",
      category: "自定义",
      summary: "点击“原文输入”粘贴文稿，再运行 AI 重点标注与调速。",
      rawText: "在这里输入你想发送到 ESP32 提词器的文稿内容。AI 会自动帮你划分短句、标注重点数据和建议语速。",
      recommendedWpm: settings.targetWpm,
      estimatedSeconds: 18,
      updatedAt: new Date().toISOString().slice(0, 10),
      segments: [
        {
          id: `${id}-seg-1`,
          text: "在这里输入你想发送到 ESP32 提词器的文稿内容。",
          speedFactor: 1.0,
          pauseAfterMs: 350,
          emphasis: "normal",
          highlights: [],
        },
        {
          id: `${id}-seg-2`,
          text: "AI 会自动帮你划分短句、标注重点数据和建议语速。",
          speedFactor: 0.92,
          pauseAfterMs: 450,
          emphasis: "key",
          highlights: [{ phrase: "重点数据", kind: "key" }],
        },
      ],
    };
    setScripts((prev) => [newScript, ...prev]);
    setActiveScriptId(id);
    setCurrentIndex(0);
    setSegmentProgress(0);
    setPlaying(false);
  };

  const handleDeleteScript = (id: string) => {
    setScripts((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (next.length === 0) return prev;
      if (activeScriptId === id) {
        setActiveScriptId(next[0].id);
        setCurrentIndex(0);
        setSegmentProgress(0);
        setPlaying(false);
      }
      return next;
    });
  };

  const handleUpdateScriptMeta = (patch: Partial<Pick<TeleprompterScript, "title" | "rawText" | "category">>) => {
    setScripts((prev) =>
      prev.map((s) =>
        s.id === activeScript.id
          ? { ...s, ...patch, updatedAt: new Date().toISOString().slice(0, 10) }
          : s
      )
    );
  };

  const handleApplyRawSplit = () => {
    const lines = splitRawTextToSegments(activeScript.rawText, profile.maxCharsPerLine);
    if (lines.length === 0) return;
    const totalChars = activeScript.rawText.replace(/\s+/g, "").length;
    const estSec = Math.max(5, Math.round((totalChars / Math.max(90, settings.targetWpm)) * 60));
    setScripts((prev) =>
      prev.map((s) =>
        s.id === activeScript.id
          ? {
              ...s,
              estimatedSeconds: estSec,
              segments: lines.map((text, idx) => ({
                id: `${s.id}-s-${Date.now()}-${idx}`,
                text,
                speedFactor: 1.0,
                pauseAfterMs: text.endsWith("。") || text.endsWith("！") || text.endsWith("？") ? 350 : 120,
                emphasis: "normal",
                highlights: [],
              })),
            }
          : s
      )
    );
    setCurrentIndex(0);
    setSegmentProgress(0);
    showToast(`已按 ${profile.resolution} 屏幕切分为 ${lines.length} 句`);
  };

  const handleAnalyzeWithAi = async () => {
    const sourceText =
      activeScript.rawText.trim() || activeScript.segments.map((s) => s.text).join("\n");
    if (!sourceText) {
      setAiError("请先输入文稿内容再运行 AI 分析。");
      return;
    }

    setAiAnalyzing(true);
    setAiError(null);
    try {
      const res = await fetch("/api/ai/analyze-script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: sourceText,
          maxCharsPerLine: profile.maxCharsPerLine,
          targetWpm: settings.targetWpm,
          mode: activeScript.mode || "script",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "AI 分析失败，请稍后重试。");
      }

      const analyzedSegments: ScriptSegment[] = (data.segments || []).map(
        (seg: Omit<ScriptSegment, "id">, idx: number) => ({
          id: `${activeScript.id}-ai-${Date.now()}-${idx}`,
          text: seg.text,
          outlineTitle: seg.outlineTitle,
          bulletPoints: seg.bulletPoints || [],
          speedFactor: seg.speedFactor,
          pauseAfterMs: seg.pauseAfterMs,
          emphasis: seg.emphasis,
          highlights: seg.highlights || [],
        })
      );

      setScripts((prev) =>
        prev.map((s) =>
          s.id === activeScript.id
            ? {
                ...s,
                summary: data.summary || s.summary,
                recommendedWpm: data.recommendedWpm || s.recommendedWpm,
                estimatedSeconds: data.estimatedSeconds || s.estimatedSeconds,
                segments: analyzedSegments,
                updatedAt: new Date().toISOString().slice(0, 10),
              }
            : s
        )
      );
      if (data.recommendedWpm) {
        setSettings((prev) => ({ ...prev, targetWpm: data.recommendedWpm }));
      }
      setCurrentIndex(0);
      setSegmentProgress(0);
      showToast(`AI 已完成 ${analyzedSegments.length} 句重点标注与节奏规划`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 分析出错");
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleUpdateSegment = (segmentId: string, patch: Partial<ScriptSegment>) => {
    setScripts((prev) =>
      prev.map((s) =>
        s.id === activeScript.id
          ? {
              ...s,
              segments: s.segments.map((seg) => (seg.id === segmentId ? { ...seg, ...patch } : seg)),
            }
          : s
      )
    );
  };

  const handleAddHighlight = (segmentId: string, phrase: string, kind: HighlightKind) => {
    setScripts((prev) =>
      prev.map((s) =>
        s.id === activeScript.id
          ? {
              ...s,
              segments: s.segments.map((seg) => {
                if (seg.id !== segmentId) return seg;
                if (seg.highlights.some((h) => h.phrase === phrase)) return seg;
                return {
                  ...seg,
                  emphasis: kind === "key" ? "key" : kind === "slow" ? "slow" : seg.emphasis,
                  highlights: [...seg.highlights, { phrase, kind }],
                };
              }),
            }
          : s
      )
    );
  };

  const handleRemoveHighlight = (segmentId: string, phrase: string) => {
    setScripts((prev) =>
      prev.map((s) =>
        s.id === activeScript.id
          ? {
              ...s,
              segments: s.segments.map((seg) =>
                seg.id === segmentId
                  ? { ...seg, highlights: seg.highlights.filter((h) => h.phrase !== phrase) }
                  : seg
              ),
            }
          : s
      )
    );
  };

  const handleJumpSegment = (idx: number) => {
    const safeIdx = Math.max(0, Math.min(activeScript.segments.length - 1, idx));
    setCurrentIndex(safeIdx);
    setSegmentProgress(0);
    pauseTimerRef.current = 0;
    setPauseCountdownMs(0);
    sendLiveControl({ index: safeIdx, progress: 0 });
  };

  const isBleOnline = bleMode === "connected" || bleMode === "simulated";
  const navItems: Array<{ id: NavTab; label: string; icon: typeof Monitor }> = [
    { id: "prompter", label: "提词台", icon: Monitor },
    { id: "editor", label: "文稿编辑", icon: FileText },
    { id: "bluetooth", label: "蓝牙设备", icon: Bluetooth },
  ];

  // Real-time total and remaining duration under current effective speed
  const durationStats = useMemo(() => {
    const segs = activeScript.segments;
    if (segs.length === 0) return { totalSec: 0, remainingSec: 0 };

    const liveRatio =
      voice.listening || voice.simulating
        ? Math.max(0.5, voice.effectiveSpeed / Math.max(0.5, currentSeg?.speedFactor || 1))
        : 1;

    let totalSec = 0;
    let remainingSec = 0;

    segs.forEach((seg, idx) => {
      const charCount = Math.max(8, seg.text.replace(/\s+/g, "").length);
      const segWpm = Math.max(65, settings.targetWpm * seg.speedFactor * liveRatio);
      const pauseSec =
        settings.autoPauseOnCue && (seg.pauseAfterMs >= 400 || seg.highlights.some((h) => h.kind === "pause"))
          ? seg.pauseAfterMs / 1000
          : 0;
      const segSec = (charCount / segWpm) * 60 + pauseSec;
      totalSec += segSec;

      if (idx > currentIndex) {
        remainingSec += segSec;
      } else if (idx === currentIndex) {
        remainingSec += Math.max(0, 1 - segmentProgress) * segSec;
      }
    });

    return {
      totalSec: Math.round(totalSec),
      remainingSec: Math.round(remainingSec),
    };
  }, [
    activeScript.segments,
    settings.targetWpm,
    settings.autoPauseOnCue,
    voice.listening,
    voice.simulating,
    voice.effectiveSpeed,
    currentSeg?.speedFactor,
    currentIndex,
    segmentProgress,
  ]);

  const editorPanel = (
    <ScriptEditorPanel
      scripts={scripts}
      activeScript={activeScript}
      profile={profile}
      currentIndex={currentIndex}
      aiAnalyzing={aiAnalyzing}
      aiError={aiError}
      syncProgress={syncProgress}
      onSelectScript={handleSelectScript}
      onCreateScript={handleCreateScript}
      onDeleteScript={handleDeleteScript}
      onUpdateScriptMeta={handleUpdateScriptMeta}
      onApplyRawSplit={handleApplyRawSplit}
      onAnalyzeWithAi={handleAnalyzeWithAi}
      onPushToEsp32={() => void handlePushToEsp32()}
      onUpdateSegment={handleUpdateSegment}
      onAddHighlight={handleAddHighlight}
      onRemoveHighlight={handleRemoveHighlight}
      onJumpToSegment={handleJumpSegment}
    />
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D10] text-[#F3F5F7]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-8 border-b border-white/[0.08] bg-[#0B0D10]/92 px-4 backdrop-blur-md sm:px-6">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab("prompter")}
          className="text-base font-bold tracking-tight text-[#F3F5F7] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400 rounded"
        >
          CueLink
        </button>

        {/* Zone 2: 4 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  active
                    ? "border-amber-400 text-[#F3F5F7]"
                    : "border-transparent text-[#9AA4B2] hover:text-[#F3F5F7]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isBleOnline) {
                setActiveTab("bluetooth");
              } else {
                setActiveTab("bluetooth");
                void handleConnectReal().catch(() => {});
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              isBleOnline
                ? "border border-emerald-400/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20"
                : "bg-amber-500 text-[#0B0D10] hover:bg-amber-400"
            }`}
          >
            <Bluetooth className="h-3.5 w-3.5" />
            {bleMode === "connected"
              ? "已连 ESP32"
              : bleMode === "simulated"
              ? "虚拟已连接"
              : "连接 ESP32"}
          </button>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-5 pb-24 sm:px-6 md:pb-8">
        {activeTab === "prompter" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left / Center Primary Anchor: ESP32 Live Mirror + Control Deck */}
            <div className="lg:col-span-7 flex flex-col gap-5">
              <Esp32ScreenPreview
                profile={profile}
                settings={settings}
                mode={activeScript.mode === "outline" ? "outline" : "script"}
                segments={activeScript.segments}
                currentIndex={currentIndex}
                segmentProgress={segmentProgress}
                playing={playing}
                effectiveSpeed={voice.effectiveSpeed}
                bleMode={bleMode}
                pauseCountdownMs={pauseCountdownMs}
                lastCommand={voice.lastCommand}
                onSelectSegment={handleJumpSegment}
                onOffsetYChange={handleOffsetYChange}
              />

              {/* Transport & Voice Control Deck */}
              <section className="rounded-xl border border-white/[0.08] bg-[#13161B] p-4 sm:p-5 flex flex-col gap-5">
                {/* Transport row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleJumpSegment(0)}
                      title="回到开头"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#1A1F27] text-[#F3F5F7] hover:bg-white/10 transition-colors"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleJumpSegment(currentIndex - 1)}
                      title="上一句"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#1A1F27] text-[#F3F5F7] hover:bg-white/10 transition-colors"
                    >
                      <SkipBack className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !playing;
                        setPlaying(next);
                        sendLiveControl({ playing: next });
                      }}
                      className="inline-flex h-11 items-center gap-2 rounded-lg bg-amber-500 px-5 text-sm font-semibold text-[#0B0D10] hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
                    >
                      {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      {playing ? "暂停滚动" : "开始滚动"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleJumpSegment(currentIndex + 1)}
                      title="下一句"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#1A1F27] text-[#F3F5F7] hover:bg-white/10 transition-colors"
                    >
                      <SkipForward className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleVoiceDetection}
                      className={`inline-flex h-11 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        voice.listening
                          ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/12 bg-[#1A1F27] text-[#F3F5F7] hover:bg-white/10"
                      }`}
                    >
                      {voice.listening ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                      {voice.listening ? "语音检测中" : "AI 语音跟读"}
                    </button>

                    <button
                      type="button"
                      onClick={toggleSimulation}
                      className={`inline-flex h-11 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        voice.simulating
                          ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                          : "border-white/12 bg-[#1A1F27] text-[#9AA4B2] hover:text-[#F3F5F7]"
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {voice.simulating ? "停止演练" : "演练模拟"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleUpdateSettings({ mirrorX: !settings.mirrorX })}
                      title="水平镜面翻转（用于分光镜）"
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border transition-colors ${
                        settings.mirrorX
                          ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                          : "border-white/12 bg-[#1A1F27] text-[#9AA4B2] hover:text-[#F3F5F7]"
                      }`}
                    >
                      <FlipHorizontal2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Live Voice, Duration & Auto-Speed Readout Strip (unboxed tabular metrics) */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 py-3 border-y border-white/[0.06] text-xs">
                  <div>
                    <div className="inline-flex items-center gap-1 text-[#647082]">
                      <Clock className="h-3 w-3" />
                      剩余 / 总时长
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold text-[#F3F5F7] tabular-nums">
                      {formatMmSs(durationStats.remainingSec)}
                      <span className="mx-1 text-xs font-normal text-[#647082]">/</span>
                      <span className="text-sm font-normal text-[#9AA4B2]">
                        {formatMmSs(durationStats.totalSec)}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[#647082]">实测语速</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-[#F3F5F7] tabular-nums">
                      {voice.measuredWpm > 0 ? voice.measuredWpm : "—"}
                      <span className="ml-1 text-xs font-normal text-[#9AA4B2]">字/分</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[#647082]">基准语速</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-[#F3F5F7] tabular-nums">
                      {settings.targetWpm}
                      <span className="ml-1 text-xs font-normal text-[#9AA4B2]">字/分</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[#647082]">当前倍率</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-amber-400 tabular-nums">
                      {voice.effectiveSpeed.toFixed(2)}×
                    </div>
                  </div>
                  <div>
                    <div className="text-[#647082]">节奏状态</div>
                    <div className="mt-1 text-sm font-semibold text-[#F3F5F7]">
                      {ACTION_LABEL[voice.action]}
                    </div>
                  </div>
                </div>

                {/* Live mic level & recognized transcript */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#9AA4B2]">
                    <div className="flex items-center gap-2 min-w-0">
                      <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#647082]" />
                      <span className="truncate">
                        {voice.transcript || voice.aiStatus || "开启“AI 语音跟读”或“演练模拟”，系统将实时检测停顿并动态调节滚屏速度。"}
                      </span>
                    </div>
                    {voice.confidence > 0 && (
                      <span className="font-mono tabular-nums shrink-0 text-[#647082]">
                        匹配 {Math.round(voice.confidence * 100)}%
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className={`h-full transition-[width] duration-100 ${
                        voice.listening ? "bg-emerald-400" : voice.simulating ? "bg-amber-400" : "bg-white/20"
                      }`}
                      style={{ width: `${Math.round(voice.micLevel * 100)}%` }}
                    />
                  </div>
                </div>

                {/* Speed & Auto-tuning sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <label className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[#9AA4B2]">
                        <Gauge className="h-3.5 w-3.5" />
                        基准语速
                      </span>
                      <span className="font-mono tabular-nums text-[#F3F5F7]">
                        {settings.targetWpm} 字/分
                      </span>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={320}
                      step={5}
                      value={settings.targetWpm}
                      onChange={(e) => handleUpdateSettings({ targetWpm: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </label>

                  <label className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[#9AA4B2]">自动调速灵敏度</span>
                      <span className="font-mono tabular-nums text-[#F3F5F7]">
                        {Math.round(settings.autoSpeedSensitivity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={settings.autoSpeedSensitivity}
                      onChange={(e) =>
                        handleUpdateSettings({ autoSpeedSensitivity: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>

                {/* Smooth manual subtitle vertical positioning & line spacing */}
                <div className="pt-4 border-t border-white/[0.06] flex flex-col gap-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[#9AA4B2]">
                      <MoveVertical className="h-3.5 w-3.5" />
                      字幕位置微调（阻尼平滑过渡）
                    </span>
                    <div className="flex items-center gap-1">
                      {[
                        { label: "靠上", val: -52 },
                        { label: "默认", val: 0 },
                        { label: "居中", val: 44 },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleOffsetYChange(preset.val, true)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            Math.abs(settings.subtitleOffsetY - preset.val) <= 4
                              ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                              : "border-white/10 bg-[#1A1F27] text-[#9AA4B2] hover:text-[#F3F5F7]"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOffsetYChange(settings.subtitleOffsetY - 14, true)}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/10 bg-[#1A1F27] px-2.5 text-xs text-[#F3F5F7] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                      上移
                    </button>
                    <input
                      type="range"
                      aria-label="字幕垂直位置偏移"
                      min={-120}
                      max={120}
                      step={1}
                      value={settings.subtitleOffsetY}
                      onChange={(e) => handleOffsetYChange(Number(e.target.value))}
                      onPointerUp={() => handleOffsetYChange(settings.subtitleOffsetY, true)}
                      className="studio-slider flex-1 min-w-[120px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleOffsetYChange(settings.subtitleOffsetY + 14, true)}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/10 bg-[#1A1F27] px-2.5 text-xs text-[#F3F5F7] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                      下移
                    </button>
                    <span className="w-16 text-right font-mono tabular-nums text-[#F3F5F7]">
                      {settings.subtitleOffsetY >= 0
                        ? `+${settings.subtitleOffsetY}`
                        : settings.subtitleOffsetY}
                      px
                    </span>
                  </div>

                  <label className="flex items-center gap-3">
                    <span className="w-16 text-[#9AA4B2] shrink-0">字幕行距</span>
                    <input
                      type="range"
                      min={1.2}
                      max={2.0}
                      step={0.05}
                      value={settings.lineGap}
                      onChange={(e) => handleUpdateSettings({ lineGap: Number(e.target.value) })}
                      className="studio-slider flex-1"
                    />
                    <span className="w-12 text-right font-mono tabular-nums text-[#F3F5F7]">
                      {settings.lineGap.toFixed(2)}
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[#9AA4B2] hover:text-[#F3F5F7]">
                    <input
                      type="checkbox"
                      checked={settings.autoSpeedEnabled}
                      onChange={(e) =>
                        handleUpdateSettings({ autoSpeedEnabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-amber-500 rounded"
                    />
                    随语速自动调节滚动速度
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[#9AA4B2] hover:text-[#F3F5F7]">
                    <input
                      type="checkbox"
                      checked={settings.autoPauseOnCue}
                      onChange={(e) =>
                        handleUpdateSettings({ autoPauseOnCue: e.target.checked })
                      }
                      className="h-4 w-4 accent-amber-500 rounded"
                    />
                    遇到停顿标注自动等待
                  </label>
                  {activeScript.mode === "outline" && (
                    <label className="inline-flex items-center gap-2 cursor-pointer text-amber-300 hover:text-amber-200">
                      <input
                        type="checkbox"
                        checked={settings.outlineHoldUntilCmd}
                        onChange={(e) =>
                          handleUpdateSettings({ outlineHoldUntilCmd: e.target.checked })
                        }
                        className="h-4 w-4 accent-amber-500 rounded"
                      />
                      大纲模式等说「下一条 / 上一条」再滚动
                    </label>
                  )}
                  {currentSeg?.highlights.some((h) => h.note) && (
                    <span className="text-amber-300">
                      当前提示：{currentSeg.highlights.find((h) => h.note)?.note}
                    </span>
                  )}
                </div>
              </section>
            </div>

            {/* Right Column: Inline Script Editor & AI Highlighting (Desktop) */}
            <div className="hidden lg:flex lg:col-span-5 flex-col h-[calc(100vh-116px)] sticky top-[76px]">
              {editorPanel}
            </div>
          </div>
        )}

        {activeTab === "editor" && (
          <div className="mx-auto max-w-4xl min-h-[72vh]">{editorPanel}</div>
        )}

        {activeTab === "bluetooth" && (
          <BluetoothPanel
            bleMode={bleMode}
            deviceName={deviceName}
            bleError={bleError}
            bleSupported={bleSupported}
            mtuBytes={mtuBytes}
            packetLogs={packetLogs}
            settings={settings}
            profile={profile}
            onConnectReal={() => void handleConnectReal()}
            onConnectSimulated={handleConnectSimulated}
            onDisconnect={handleDisconnect}
            onChangeMtu={handleChangeMtu}
            onClearLogs={() => setPacketLogs([])}
            onUpdateSettings={handleUpdateSettings}
            onSyncConfigNow={() => void bleClient.sendConfig(profile, settings)}
            onOpenFirmware={() => setActiveTab("firmware")}
          />
        )}

        {activeTab === "firmware" && (
          <div className="flex flex-col gap-4">
            <div>
              <button
                type="button"
                onClick={() => setActiveTab("bluetooth")}
                className="text-xs text-[#9AA4B2] hover:text-[#F3F5F7] transition-colors"
              >
                ← 返回蓝牙设备配置
              </button>
            </div>
            <FirmwarePanel profile={profile} settings={settings} />
          </div>
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (total chrome <= 15% viewport height) */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-3 border-t border-white/[0.08] bg-[#0B0D10]/94 backdrop-blur-md pb-safe md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-1 transition-colors ${
                active ? "text-amber-400" : "text-[#9AA4B2]"
              }`}
            >
              <Icon className="h-[19px] w-[19px]" />
              <span className="text-[10px] font-medium whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Lightweight Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-white/15 bg-[#1A1F27] px-4 py-2.5 text-xs font-medium text-[#F3F5F7] shadow-2xl whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
