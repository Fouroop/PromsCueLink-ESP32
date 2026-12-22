import { useRef, useState } from "react";
import {
  Check,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  DisplayProfile,
  HighlightKind,
  PromptMode,
  ScriptSegment,
  TeleprompterScript,
} from "../types";
import { HighlightText } from "./HighlightText";

interface ScriptEditorPanelProps {
  scripts: TeleprompterScript[];
  activeScript: TeleprompterScript;
  profile: DisplayProfile;
  currentIndex: number;
  aiAnalyzing: boolean;
  aiError: string | null;
  syncProgress: { current: number; total: number } | null;
  onSelectScript: (id: string) => void;
  onCreateScript: () => void;
  onDeleteScript: (id: string) => void;
  onUpdateScriptMeta: (patch: Partial<Pick<TeleprompterScript, "title" | "rawText" | "category" | "mode">>) => void;
  onApplyRawSplit: () => void;
  onAnalyzeWithAi: () => void;
  onPushToEsp32: () => void;
  onUpdateSegment: (segmentId: string, patch: Partial<ScriptSegment>) => void;
  onAddHighlight: (segmentId: string, phrase: string, kind: HighlightKind) => void;
  onRemoveHighlight: (segmentId: string, phrase: string) => void;
  onJumpToSegment: (index: number) => void;
}

const HIGHLIGHT_OPTIONS: Array<{ kind: HighlightKind; label: string; activeClass: string }> = [
  { kind: "key", label: "重点", activeClass: "bg-amber-500/20 text-amber-300 border-amber-400/50" },
  { kind: "number", label: "数据", activeClass: "bg-sky-500/20 text-sky-300 border-sky-400/50" },
  { kind: "slow", label: "放慢", activeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-400/50" },
  { kind: "pause", label: "停顿", activeClass: "bg-rose-500/20 text-rose-300 border-rose-400/50" },
];

export function ScriptEditorPanel({
  scripts,
  activeScript,
  profile,
  currentIndex,
  aiAnalyzing,
  aiError,
  syncProgress,
  onSelectScript,
  onCreateScript,
  onDeleteScript,
  onUpdateScriptMeta,
  onApplyRawSplit,
  onAnalyzeWithAi,
  onPushToEsp32,
  onUpdateSegment,
  onAddHighlight,
  onRemoveHighlight,
  onJumpToSegment,
}: ScriptEditorPanelProps) {
  const [subMode, setSubMode] = useState<"segments" | "raw">("segments");
  const [brushKind, setBrushKind] = useState<HighlightKind>("key");
  const [editingSegId, setEditingSegId] = useState<string | null>(null);
  const [customPhrase, setCustomPhrase] = useState("");
  const rawInputRef = useRef<HTMLTextAreaElement>(null);

  const handleMarkSelection = (seg: ScriptSegment) => {
    const sel = window.getSelection()?.toString().trim();
    if (sel && seg.text.includes(sel)) {
      onAddHighlight(seg.id, sel, brushKind);
      window.getSelection()?.removeAllRanges();
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Script Selector Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <select
            aria-label="选择文稿"
            value={activeScript.id}
            onChange={(e) => onSelectScript(e.target.value)}
            className="min-w-0 flex-1 max-w-sm rounded-lg bg-[#1A1F27] border border-white/10 px-3 py-2 text-sm text-[#F3F5F7] focus:outline-none focus:border-amber-400/60"
          >
            {scripts.map((s) => (
              <option key={s.id} value={s.id} className="bg-[#13161B]">
                {s.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onCreateScript}
            title="新建文稿"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1A1F27] text-[#F3F5F7] hover:bg-white/10 transition-colors"
          >
            <Plus className="h-4 w-4" />
          </button>
          {scripts.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteScript(activeScript.id)}
              title="删除当前文稿"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1A1F27] text-[#9AA4B2] hover:text-rose-400 hover:border-rose-400/40 transition-colors"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Prompt mode & Editor sub-mode switches */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-[#1A1F27] p-1 border border-white/[0.06]">
            {(
              [
                { id: "script", label: "逐字稿" },
                { id: "outline", label: "大纲提词" },
              ] as Array<{ id: PromptMode; label: string }>
            ).map((m) => {
              const currentMode: PromptMode = activeScript.mode === "outline" ? "outline" : "script";
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateScriptMeta({ mode: m.id })}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    currentMode === m.id ? "bg-amber-500 text-[#0B0D10]" : "text-[#9AA4B2] hover:text-[#F3F5F7]"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#1A1F27] p-1 border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setSubMode("segments")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                subMode === "segments" ? "bg-[#0B0D10] text-[#F3F5F7]" : "text-[#9AA4B2] hover:text-[#F3F5F7]"
              }`}
            >
              分句标注
            </button>
            <button
              type="button"
              onClick={() => setSubMode("raw")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                subMode === "raw" ? "bg-[#0B0D10] text-[#F3F5F7]" : "text-[#9AA4B2] hover:text-[#F3F5F7]"
              }`}
            >
              原文输入
            </button>
          </div>
        </div>
      </div>

      {/* Action bar: AI Analyze & Push to ESP32 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#9AA4B2] tabular-nums">
          <span>{activeScript.segments.length} 句</span>
          <span aria-hidden="true">·</span>
          <span>约 {activeScript.estimatedSeconds} 秒</span>
          <span aria-hidden="true">·</span>
          <span>建议 {activeScript.recommendedWpm} 字/分</span>
          <span aria-hidden="true">·</span>
          <span>适配 {profile.maxCharsPerLine} 字/行</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={aiAnalyzing}
            onClick={onAnalyzeWithAi}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {aiAnalyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {aiAnalyzing ? "AI 分析中…" : "AI 重点标注与调速"}
          </button>

          <button
            type="button"
            disabled={syncProgress !== null}
            onClick={onPushToEsp32}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-[#0B0D10] hover:bg-amber-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {syncProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {syncProgress ? `发送 ${syncProgress.current}/${syncProgress.total}` : "发送到 ESP32"}
          </button>
        </div>
      </div>

      {activeScript.summary ? (
        <p className="text-xs text-[#9AA4B2] leading-relaxed">{activeScript.summary}</p>
      ) : null}

      {aiError ? (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {aiError}
        </div>
      ) : null}

      {subMode === "raw" ? (
        <div className="flex flex-1 flex-col gap-3 min-h-[260px]">
          <input
            type="text"
            value={activeScript.title}
            onChange={(e) => onUpdateScriptMeta({ title: e.target.value })}
            placeholder="文稿标题"
            className="rounded-lg bg-[#1A1F27] border border-white/10 px-3.5 py-2 text-sm font-medium text-[#F3F5F7] focus:outline-none focus:border-amber-400/60"
          />
          <textarea
            ref={rawInputRef}
            value={activeScript.rawText}
            onChange={(e) => onUpdateScriptMeta({ rawText: e.target.value })}
            placeholder="在此粘贴或输入手机端口播文稿，点击“快速切句”或“AI 重点标注与调速”自动适配 ESP32 屏幕…"
            className="flex-1 min-h-[220px] resize-none rounded-xl bg-[#13161B] border border-white/10 p-4 text-sm leading-relaxed text-[#F3F5F7] placeholder:text-[#647082] focus:outline-none focus:border-amber-400/60"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#647082] tabular-nums">
              共 {activeScript.rawText.replace(/\s+/g, "").length} 字
            </span>
            <button
              type="button"
              onClick={() => {
                onApplyRawSplit();
                setSubMode("segments");
              }}
              className="rounded-lg border border-white/15 bg-[#1A1F27] px-3.5 py-2 text-xs font-medium text-[#F3F5F7] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              快速按屏幕切句
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3 min-h-0">
          {/* Highlight brush selector */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#9AA4B2]">划选句子内词句即可快速标注：</span>
            <div className="flex items-center gap-1">
              {HIGHLIGHT_OPTIONS.map((opt) => (
                <button
                  key={opt.kind}
                  type="button"
                  onClick={() => setBrushKind(opt.kind)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    brushKind === opt.kind
                      ? opt.activeClass
                      : "border-white/10 bg-transparent text-[#9AA4B2] hover:text-[#F3F5F7]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Segment list */}
          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#13161B]">
            {activeScript.segments.map((seg, idx) => {
              const isCurrent = idx === currentIndex;
              const isEditing = editingSegId === seg.id;
              return (
                <div
                  key={seg.id}
                  className={`px-3.5 py-3 transition-colors ${
                    isCurrent ? "bg-amber-500/[0.06]" : "hover:bg-white/[0.025]"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => onJumpToSegment(idx)}
                      className={`mt-0.5 w-6 shrink-0 text-right font-mono text-xs tabular-nums ${
                        isCurrent ? "text-amber-400 font-semibold" : "text-[#647082] hover:text-[#F3F5F7]"
                      }`}
                    >
                      {String(idx + 1).padStart(2, "0")}
                    </button>

                    <div className="min-w-0 flex-1">
                      {activeScript.mode === "outline" && (
                        <div className="mb-1 text-xs font-semibold text-amber-300">
                          {seg.outlineTitle || `要点 ${String(idx + 1).padStart(2, "0")}`}
                        </div>
                      )}
                      <p
                        onMouseUp={() => handleMarkSelection(seg)}
                        className="text-sm leading-relaxed text-[#F3F5F7] select-text cursor-text"
                      >
                        <HighlightText text={seg.text} highlights={seg.highlights} isActive />
                      </p>
                      {activeScript.mode === "outline" && seg.bulletPoints && seg.bulletPoints.length > 0 && (
                        <div className="mt-1 text-xs text-[#9AA4B2]">
                          {seg.bulletPoints.join(" · ")}
                        </div>
                      )}

                      {/* Quiet inline metadata & controls */}
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9AA4B2]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono tabular-nums">{seg.speedFactor.toFixed(2)}×</span>
                          {seg.pauseAfterMs > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">停 {seg.pauseAfterMs}ms</span>
                            </>
                          )}
                          {seg.highlights.map((hl, hi) => (
                            <button
                              key={`${hl.phrase}-${hi}`}
                              type="button"
                              onClick={() => onRemoveHighlight(seg.id, hl.phrase)}
                              title="点击移除该标注"
                              className="inline-flex items-center gap-1 text-[#9AA4B2] hover:text-rose-300 transition-colors"
                            >
                              <span>·</span>
                              <span className="truncate max-w-[110px]">{hl.phrase}</span>
                              <X className="h-3 w-3 shrink-0" />
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingSegId(isEditing ? null : seg.id);
                            setCustomPhrase("");
                          }}
                          className="text-xs text-[#9AA4B2] hover:text-amber-300 whitespace-nowrap shrink-0"
                        >
                          {isEditing ? "收起" : "调速/标注"}
                        </button>
                      </div>

                      {isEditing && (
                        <div className="mt-3 pt-3 border-t border-white/[0.06] flex flex-col gap-2.5 text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={seg.outlineTitle || ""}
                              onChange={(e) => onUpdateSegment(seg.id, { outlineTitle: e.target.value })}
                              placeholder="大纲条目标题（如 01. 核心亮点）"
                              className="rounded-md bg-[#0B0D10] border border-white/10 px-2.5 py-1.5 text-xs text-[#F3F5F7] focus:outline-none focus:border-amber-400/60"
                            />
                            <input
                              type="text"
                              value={(seg.bulletPoints || []).join(" / ")}
                              onChange={(e) =>
                                onUpdateSegment(seg.id, {
                                  bulletPoints: e.target.value
                                    .split(/[/｜|，,]/)
                                    .map((v) => v.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="关键词要点（用 / 分隔）"
                              className="rounded-md bg-[#0B0D10] border border-white/10 px-2.5 py-1.5 text-xs text-[#F3F5F7] focus:outline-none focus:border-amber-400/60"
                            />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="flex items-center gap-2">
                              <span className="w-14 text-[#9AA4B2] shrink-0">语速倍率</span>
                              <input
                                type="range"
                                min={0.6}
                                max={1.35}
                                step={0.05}
                                value={seg.speedFactor}
                                onChange={(e) =>
                                  onUpdateSegment(seg.id, { speedFactor: Number(e.target.value) })
                                }
                                className="studio-slider flex-1"
                              />
                              <span className="w-10 text-right font-mono tabular-nums text-[#F3F5F7]">
                                {seg.speedFactor.toFixed(2)}×
                              </span>
                            </label>
                            <label className="flex items-center gap-2">
                              <span className="w-14 text-[#9AA4B2] shrink-0">句末停顿</span>
                              <input
                                type="range"
                                min={0}
                                max={1500}
                                step={50}
                                value={seg.pauseAfterMs}
                                onChange={(e) =>
                                  onUpdateSegment(seg.id, { pauseAfterMs: Number(e.target.value) })
                                }
                                className="studio-slider flex-1"
                              />
                              <span className="w-12 text-right font-mono tabular-nums text-[#F3F5F7]">
                                {seg.pauseAfterMs}ms
                              </span>
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={customPhrase}
                              onChange={(e) => setCustomPhrase(e.target.value)}
                              placeholder="输入句内词句添加标注…"
                              className="flex-1 min-w-[140px] rounded-md bg-[#0B0D10] border border-white/10 px-2.5 py-1.5 text-xs text-[#F3F5F7] focus:outline-none focus:border-amber-400/60"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const trimmed = customPhrase.trim();
                                if (trimmed && seg.text.includes(trimmed)) {
                                  onAddHighlight(seg.id, trimmed, brushKind);
                                  setCustomPhrase("");
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-[#1A1F27] px-2.5 py-1.5 text-xs text-[#F3F5F7] hover:bg-white/10 whitespace-nowrap shrink-0"
                            >
                              <Check className="h-3.5 w-3.5" />
                              添加{HIGHLIGHT_OPTIONS.find((o) => o.kind === brushKind)?.label}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
