import { HighlightKind, HighlightRange } from "../types";

interface HighlightTextProps {
  text: string;
  highlights: HighlightRange[];
  monochrome?: boolean;
  isActive?: boolean;
}

const KIND_STYLE_COLOR: Record<HighlightKind, string> = {
  key: "text-amber-300 bg-amber-500/18 border-b border-amber-400/70 px-0.5 rounded-[2px]",
  number: "text-sky-300 bg-sky-500/18 border-b border-sky-400/70 px-0.5 rounded-[2px] tabular-nums",
  slow: "text-emerald-300 bg-emerald-500/16 border-b border-emerald-400/60 px-0.5 rounded-[2px]",
  pause: "text-rose-300 bg-rose-500/18 border-b border-rose-400/60 px-0.5 rounded-[2px]",
};

const KIND_LABEL: Record<HighlightKind, string> = {
  key: "重点",
  number: "数据",
  slow: "放慢",
  pause: "停顿",
};

export function HighlightText({ text, highlights, monochrome = false, isActive = true }: HighlightTextProps) {
  if (!highlights || highlights.length === 0) {
    return <span>{text}</span>;
  }

  // Build non-overlapping sorted ranges from phrase matches
  const ranges: Array<{ start: number; end: number; kind: HighlightKind; note?: string }> = [];
  for (const hl of highlights) {
    if (!hl.phrase) continue;
    const idx = text.indexOf(hl.phrase);
    if (idx === -1) continue;
    ranges.push({
      start: idx,
      end: idx + hl.phrase.length,
      kind: hl.kind,
      note: hl.note,
    });
  }

  if (ranges.length === 0) {
    return <span>{text}</span>;
  }

  ranges.sort((a, b) => a.start - b.start);
  const filtered: typeof ranges = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start >= cursor) {
      filtered.push(r);
      cursor = r.end;
    }
  }

  const nodes: Array<React.ReactNode> = [];
  let pos = 0;
  filtered.forEach((r, i) => {
    if (r.start > pos) {
      nodes.push(<span key={`plain-${i}`}>{text.slice(pos, r.start)}</span>);
    }
    const chunk = text.slice(r.start, r.end);
    if (monochrome) {
      nodes.push(
        <span
          key={`hl-${i}`}
          className={isActive ? "underline decoration-2 underline-offset-4 decoration-sky-300 font-semibold" : "underline underline-offset-2"}
        >
          {chunk}
        </span>
      );
    } else {
      nodes.push(
        <span
          key={`hl-${i}`}
          title={r.note ? `${KIND_LABEL[r.kind]} · ${r.note}` : KIND_LABEL[r.kind]}
          className={isActive ? KIND_STYLE_COLOR[r.kind] : "underline decoration-white/30 underline-offset-2"}
        >
          {chunk}
        </span>
      );
    }
    pos = r.end;
  });

  if (pos < text.length) {
    nodes.push(<span key="tail">{text.slice(pos)}</span>);
  }

  return <>{nodes}</>;
}
