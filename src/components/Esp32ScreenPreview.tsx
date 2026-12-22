import { useEffect, useRef, useState } from "react";
import { BleConnectionMode, DisplayProfile, DisplaySettings, PromptMode, ScriptSegment } from "../types";
import { HighlightText } from "./HighlightText";

interface Esp32ScreenPreviewProps {
  profile: DisplayProfile;
  settings: DisplaySettings;
  mode: PromptMode;
  segments: ScriptSegment[];
  currentIndex: number;
  segmentProgress: number;
  playing: boolean;
  effectiveSpeed: number;
  bleMode: BleConnectionMode;
  pauseCountdownMs: number;
  lastCommand?: string;
  onSelectSegment: (index: number) => void;
  onOffsetYChange: (offsetY: number) => void;
}

const MIN_OFFSET_Y = -120;
const MAX_OFFSET_Y = 120;

function rubberClamp(val: number, min: number, max: number): number {
  if (val < min) return min - Math.min(24, (min - val) * 0.28);
  if (val > max) return max + Math.min(24, (val - max) * 0.28);
  return val;
}

export function Esp32ScreenPreview({
  profile,
  settings,
  mode,
  segments,
  currentIndex,
  segmentProgress,
  playing,
  effectiveSpeed,
  bleMode,
  pauseCountdownMs,
  lastCommand,
  onSelectSegment,
  onOffsetYChange,
}: Esp32ScreenPreviewProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Animation state kept in refs for zero-jank 60/120fps compositor motion
  const currentYRef = useRef<number>(0);
  const targetYRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const draggingRef = useRef<boolean>(false);
  const dragMovedRef = useRef<boolean>(false);
  const dragStartYRef = useRef<number>(0);
  const dragStartOffsetRef = useRef<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [liveDragOffset, setLiveDragOffset] = useState<number | null>(null);

  // Sync latest React props into refs for RAF spring loop
  const stateRef = useRef({
    currentIndex,
    segmentProgress,
    playing,
    offsetY: settings.subtitleOffsetY,
    monochrome: profile.monochrome,
  });
  stateRef.current = {
    currentIndex,
    segmentProgress,
    playing,
    offsetY: liveDragOffset ?? settings.subtitleOffsetY,
    monochrome: profile.monochrome,
  };

  // GPU-composited critically-damped spring / exponential ease loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const viewport = viewportRef.current;
      const track = trackRef.current;
      const s = stateRef.current;
      const activeEl = itemRefs.current[s.currentIndex];

      if (viewport && track && activeEl) {
        const anchorRatio = s.monochrome ? 0.37 : 0.39;
        const anchorPx = viewport.clientHeight * anchorRatio;
        const activeOffset = activeEl.offsetTop + activeEl.clientHeight * (0.28 + s.segmentProgress * 0.45);
        const computedTarget = anchorPx - activeOffset + s.offsetY;
        targetYRef.current = computedTarget;

        if (!initializedRef.current) {
          currentYRef.current = computedTarget;
          velocityRef.current = 0;
          initializedRef.current = true;
        } else if (draggingRef.current) {
          // Ultra-responsive tracking during active touch/mouse drag
          const alpha = 1 - Math.exp(-dt * 28);
          currentYRef.current += (computedTarget - currentYRef.current) * alpha;
          velocityRef.current = 0;
        } else {
          // Critically-damped spring settle for silky manual nudge & line jump transitions
          const stiffness = s.playing ? 68 : 96;
          const damping = 2 * Math.sqrt(stiffness);
          const displacement = currentYRef.current - computedTarget;
          const accel = -stiffness * displacement - damping * velocityRef.current;
          velocityRef.current += accel * dt;
          currentYRef.current += velocityRef.current * dt;

          if (Math.abs(displacement) < 0.08 && Math.abs(velocityRef.current) < 0.25) {
            currentYRef.current = computedTarget;
            velocityRef.current = 0;
          }
        }

        track.style.transform = `translate3d(0, ${currentYRef.current.toFixed(2)}px, 0)`;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Recalculate cleanly when screen profile changes
  useEffect(() => {
    itemRefs.current = itemRefs.current.slice(0, segments.length);
  }, [segments.length]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    draggingRef.current = true;
    dragMovedRef.current = false;
    dragStartYRef.current = e.clientY;
    dragStartOffsetRef.current = settings.subtitleOffsetY;
    setIsDragging(true);
    setLiveDragOffset(settings.subtitleOffsetY);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const rawDelta = e.clientY - dragStartYRef.current;
    if (Math.abs(rawDelta) > 5) {
      dragMovedRef.current = true;
    }
    const dir = settings.mirrorY ? -1 : 1;
    const nextRaw = dragStartOffsetRef.current + rawDelta * dir;
    const damped = rubberClamp(nextRaw, MIN_OFFSET_Y, MAX_OFFSET_Y);
    setLiveDragOffset(damped);
    // Stream throttled live offset to ESP32 while dragging
    const clamped = Math.max(MIN_OFFSET_Y, Math.min(MAX_OFFSET_Y, Math.round(nextRaw)));
    onOffsetYChange(clamped);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    setLiveDragOffset(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const totalProgress = segments.length > 0 ? ((currentIndex + segmentProgress) / segments.length) * 100 : 0;
  const mirrorTransform = `${settings.mirrorX ? "scaleX(-1)" : ""} ${settings.mirrorY ? "scaleY(-1)" : ""}`.trim();
  const brightnessFilter = `brightness(${0.42 + (settings.brightness / 100) * 0.68})`;

  const computedFontPx = profile.monochrome
    ? Math.max(15, Math.min(22, Math.round(settings.fontSize * 0.62)))
    : Math.max(18, Math.min(34, settings.fontSize));

  const currentSeg = segments[currentIndex];
  const isBleLive = bleMode === "connected" || bleMode === "simulated";
  const displayedOffset = Math.round(liveDragOffset ?? settings.subtitleOffsetY);

  return (
    <div className="flex flex-col gap-3">
      {/* Screen metadata row — zero pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9AA4B2]">
        <div className="flex items-center gap-2">
          <span className="font-medium text-[#F3F5F7]">{profile.name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{profile.resolution}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{profile.driverChip}</span>
        </div>
        <div className="flex items-center gap-2 tabular-nums font-mono">
          <span>{isBleLive ? (bleMode === "connected" ? "BLE 实时同步" : "虚拟屏镜像") : "本地预览"}</span>
          <span aria-hidden="true">·</span>
          <span>{effectiveSpeed.toFixed(2)}×</span>
          <span aria-hidden="true">·</span>
          <span className={displayedOffset !== 0 ? "text-amber-300" : ""}>
            Y {displayedOffset >= 0 ? `+${displayedOffset}` : displayedOffset}px
          </span>
          {settings.mirrorX || settings.mirrorY ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400">镜面</span>
            </>
          ) : null}
        </div>
      </div>

      {/* Physical ESP32 display bezel */}
      <div className="relative rounded-2xl bg-[#07080A] p-3.5 sm:p-5 border border-white/10 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)]">
        {/* Corner PCB mounting screws */}
        <div className="pointer-events-none hidden sm:block absolute top-2.5 left-2.5 h-2 w-2 rounded-full border border-white/15 bg-[#15181E]" />
        <div className="pointer-events-none hidden sm:block absolute top-2.5 right-2.5 h-2 w-2 rounded-full border border-white/15 bg-[#15181E]" />
        <div className="pointer-events-none hidden sm:block absolute bottom-2.5 left-2.5 h-2 w-2 rounded-full border border-white/15 bg-[#15181E]" />
        <div className="pointer-events-none hidden sm:block absolute bottom-2.5 right-2.5 h-2 w-2 rounded-full border border-white/15 bg-[#15181E]" />

        {/* Screen viewport */}
        <div
          className={`relative w-full overflow-hidden rounded-lg border ${
            profile.monochrome ? "border-sky-400/25 bg-[#02060B]" : "border-white/12 bg-[#040507]"
          } ${profile.aspectClass} min-h-[220px] max-h-[430px]`}
          style={{ filter: brightnessFilter }}
        >
          {/* Mirror container */}
          <div className="relative h-full w-full" style={{ transform: mirrorTransform || undefined }}>
            {/* Top micro status band inside ESP32 screen */}
            <div
              className={`absolute top-0 left-0 right-0 z-20 flex items-center justify-between px-3.5 py-2 text-[11px] font-mono tabular-nums ${
                profile.monochrome
                  ? "bg-[#02060B]/92 text-sky-300 border-b border-sky-400/20"
                  : "bg-[#040507]/88 text-[#9AA4B2] border-b border-white/[0.06]"
              }`}
            >
              <span>
                {mode === "outline" ? "大纲" : "逐字"} {currentIndex + 1}/{Math.max(1, segments.length)}
              </span>
              <span>
                {lastCommand
                  ? `指令 · ${lastCommand}`
                  : isDragging
                  ? `拖动 Y ${displayedOffset >= 0 ? `+${displayedOffset}` : displayedOffset}px`
                  : pauseCountdownMs > 0
                  ? `停顿 ${(pauseCountdownMs / 1000).toFixed(1)}s`
                  : mode === "outline" && settings.outlineHoldUntilCmd
                  ? "说「下一条 / 上一条」"
                  : playing
                  ? `${Math.round(settings.targetWpm * effectiveSpeed)} 字/分`
                  : "上下拖动微调字幕"}
              </span>
              <span>
                {currentSeg?.emphasis === "key"
                  ? "重点"
                  : currentSeg?.emphasis === "slow"
                  ? "放慢"
                  : "标准"}
              </span>
            </div>

            {/* Optional eye-line guide reticle (shifts smoothly with manual Y offset) */}
            {settings.showGuideLine && (
              <div
                className={`pointer-events-none absolute left-0 right-0 z-10 border-t border-dashed transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  profile.monochrome ? "border-sky-400/45" : "border-amber-400/50"
                }`}
                style={{
                  top: profile.monochrome ? "37%" : "39%",
                  transform: `translate3d(0, ${displayedOffset * 0.45}px, 0)`,
                }}
              />
            )}

            {/* Drag-interactive compositor viewport */}
            <div
              ref={viewportRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              className={`relative h-full w-full overflow-hidden px-4 sm:px-7 select-none touch-none ${
                isDragging ? "cursor-grabbing" : "cursor-grab"
              }`}
            >
              {segments.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-[#647082]">
                  暂无文稿，请先在文稿编辑区输入或导入内容
                </div>
              ) : (
                <div
                  ref={trackRef}
                  className="flex flex-col will-change-transform"
                  style={{ gap: `${Math.max(12, Math.round(computedFontPx * (settings.lineGap - 0.8)))}px` }}
                >
                  {segments.map((seg, idx) => {
                    const isActive = idx === currentIndex;
                    const isPast = idx < currentIndex;
                    const baseColor = profile.monochrome
                      ? isActive
                        ? "text-sky-200"
                        : isPast
                        ? "text-sky-900/80"
                        : "text-sky-300/45"
                      : isActive
                      ? settings.highContrast
                        ? "text-white"
                        : "text-[#E5E9F0]"
                      : isPast
                      ? "text-white/22"
                      : "text-white/46";

                    return (
                      <button
                        key={seg.id}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => {
                          if (dragMovedRef.current) return;
                          onSelectSegment(idx);
                        }}
                        className={`text-left tracking-[0.01em] transition-[color,opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] origin-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400 rounded ${baseColor} ${
                          isActive ? "font-semibold opacity-100 scale-100" : "font-normal scale-[0.93]"
                        }`}
                        style={{
                          fontSize: `${computedFontPx}px`,
                          lineHeight: settings.lineGap,
                        }}
                      >
                        {mode === "outline" ? (
                          <div className="flex flex-col gap-1">
                            <div className={profile.monochrome ? "text-sky-200" : isActive ? "text-amber-300" : ""}>
                              {seg.outlineTitle || `${String(idx + 1).padStart(2, "0")}. ${seg.text.slice(0, 14)}`}
                            </div>
                            {seg.bulletPoints && seg.bulletPoints.length > 0 ? (
                              <div
                                className="font-normal opacity-90"
                                style={{ fontSize: `${Math.max(13, Math.round(computedFontPx * 0.72))}px` }}
                              >
                                {seg.bulletPoints.map((bp, bi) => (
                                  <div key={bi}>· {bp}</div>
                                ))}
                              </div>
                            ) : (
                              <div
                                className="font-normal opacity-85"
                                style={{ fontSize: `${Math.max(13, Math.round(computedFontPx * 0.72))}px` }}
                              >
                                <HighlightText
                                  text={seg.text}
                                  highlights={seg.highlights}
                                  monochrome={profile.monochrome}
                                  isActive={isActive}
                                />
                              </div>
                            )}
                          </div>
                        ) : (
                          <HighlightText
                            text={seg.text}
                            highlights={seg.highlights}
                            monochrome={profile.monochrome}
                            isActive={isActive}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Subtle top/bottom fade scrims for lens focus */}
            <div className="pointer-events-none absolute top-8 left-0 right-0 h-11 bg-gradient-to-b from-[#040507] to-transparent" />
            <div className="pointer-events-none absolute bottom-1.5 left-0 right-0 h-12 bg-gradient-to-t from-[#040507] to-transparent" />

            {/* Subtle hardware panel texture */}
            <div
              className={`pointer-events-none absolute inset-0 ${
                profile.monochrome ? "oled-scanlines opacity-75" : "pixel-grid opacity-30"
              }`}
            />

            {/* Bottom progress bar */}
            {settings.showProgressBar && (
              <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/10">
                <div
                  className={`h-full transition-[width] duration-150 ${
                    profile.monochrome ? "bg-sky-400" : "bg-amber-400"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, totalProgress))}%` }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
