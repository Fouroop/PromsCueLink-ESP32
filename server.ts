import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const app = express();
app.use(express.json({ limit: "2mb" }));

interface HighlightRange {
  phrase: string;
  kind: "key" | "number" | "pause" | "slow";
  note?: string;
}

interface AnalyzedSegment {
  text: string;
  outlineTitle?: string;
  bulletPoints?: string[];
  speedFactor: number;
  pauseAfterMs: number;
  emphasis: "normal" | "key" | "slow";
  highlights: HighlightRange[];
}

function getApiErrorDetails(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string; code?: number };
  const status = typeof e?.status === "number" ? e.status : 500;
  const rawMessage = e?.message || "AI service request failed";
  if (rawMessage.includes("API_KEY_INVALID") || rawMessage.includes("PERMISSION_DENIED") || status === 401 || status === 403) {
    return {
      status: 403,
      message: "Gemini API Key 无效或未配置，请在 Settings > Secrets 面板检查 GEMINI_API_KEY。",
    };
  }
  if (rawMessage.includes("RESOURCE_EXHAUSTED") || status === 429) {
    return {
      status: 429,
      message: "AI 请求达到配额上限，请稍后再试或在 Settings > Secrets 中检查配额。",
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: rawMessage };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
});

app.post("/api/ai/analyze-script", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: "未检测到 GEMINI_API_KEY，请在 Settings > Secrets 面板配置后重试。",
      });
    }

    const { content, maxCharsPerLine = 18, targetWpm = 195, mode = "script" } = req.body ?? {};
    if (typeof content !== "string" || !content.trim()) {
      return res.status(400).json({ error: "请先输入提词文稿内容。" });
    }

    const trimmed = content.trim().slice(0, 12000);
    const safeMaxChars = Math.max(8, Math.min(48, Number(maxCharsPerLine) || 18));
    const safeTargetWpm = Math.max(90, Math.min(360, Number(targetWpm) || 195));
    const isOutline = mode === "outline";

    const prompt = [
      `你是一名专业的演播室提词编导与语音节奏工程师。请分析下面这段口播/演讲文稿，并为其生成适合 ESP32 小屏提词器的分段、大纲要点与重点标注数据。`,
      `当前模式：${isOutline ? "大纲提词模式（提炼结构化小标题与口播关键词）" : "逐字稿模式（保留完整口播句并附带大纲摘要）"}`,
      `约束条件：`,
      isOutline
        ? `1. 按逻辑模块拆分为 4~10 条清晰的大纲条目 segments，每条提供简短有力的 outlineTitle（如 "01. 痛点开场"）以及 1~3 个口播关键词 bulletPoints，同时保留 text 供语音匹配使用。`
        : `1. 将原文按语义气口切分为短句 segments，保留原文全部信息，不得凭空改写或遗漏核心句子，同时为每句生成简短的 outlineTitle 与 1~2 个关键词 bulletPoints 便于切换大纲视图。`,
      `2. 每个 segment 的 text 长度尽量控制在 ${safeMaxChars * 2} 个汉字以内，便于 ESP32 小屏分屏滚动阅读。`,
      `3. 为重点结论、核心卖点、转折句标注 highlights（kind 取值：key=核心重点，number=关键数据，slow=放慢强调，pause=停顿换气）。`,
      `4. highlights 中的 phrase 必须原样出现在对应 segment.text 中。`,
      `5. 为每个 segment 给出合理的 speedFactor（0.65 到 1.25；含重点数据或金句时应降低到 0.72~0.88，过渡衔接句可为 1.0~1.12）和 pauseAfterMs（0 到 1200 毫秒；结尾/金句后建议 450~900）。`,
      `6. 目标语速参考：${safeTargetWpm} 字/分钟。`,
      `7. summary 用一句话总结文稿主题与建议口播语气。`,
      ``,
      `文稿正文：`,
      trimmed,
    ].join("\n");

    const interaction = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      input: prompt,
      store: false,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            summary: { type: "string", description: "一句话总结文稿主题与建议口播语气" },
            recommendedWpm: { type: "integer", description: "建议整体口播语速（字/分钟）" },
            estimatedSeconds: { type: "integer", description: "预计总口播时长（秒）" },
            segments: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  outlineTitle: { type: "string", description: "大纲条目标题，如 01. 核心亮点" },
                  bulletPoints: {
                    type: "array",
                    items: { type: "string" },
                    description: "1~3 个口播关键词要点",
                  },
                  text: { type: "string", description: "提词短句正文" },
                  speedFactor: { type: "number", description: "该句相对基准语速倍率 0.65~1.25" },
                  pauseAfterMs: { type: "integer", description: "句末建议停顿毫秒数 0~1200" },
                  emphasis: {
                    type: "string",
                    enum: ["normal", "key", "slow"],
                    description: "整句强调级别",
                  },
                  highlights: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        phrase: { type: "string", description: "需高亮的原样词句" },
                        kind: {
                          type: "string",
                          enum: ["key", "number", "pause", "slow"],
                        },
                        note: { type: "string", description: "简短提示，如重读/停顿" },
                      },
                      required: ["phrase", "kind"],
                    },
                  },
                },
                required: ["outlineTitle", "bulletPoints", "text", "speedFactor", "pauseAfterMs", "emphasis", "highlights"],
              },
            },
          },
          required: ["summary", "recommendedWpm", "estimatedSeconds", "segments"],
        },
      },
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      return res.status(502).json({ error: "AI 未返回有效分析结果，请稍后重试。" });
    }

    const parsed = JSON.parse(jsonText) as {
      summary?: string;
      recommendedWpm?: number;
      estimatedSeconds?: number;
      segments?: AnalyzedSegment[];
    };

    const segments = Array.isArray(parsed.segments)
      ? parsed.segments
          .filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0)
          .map((s) => ({
            text: s.text.trim(),
            outlineTitle: typeof s.outlineTitle === "string" ? s.outlineTitle.trim() : undefined,
            bulletPoints: Array.isArray(s.bulletPoints)
              ? s.bulletPoints.filter((b) => typeof b === "string" && b.trim()).map((b) => b.trim()).slice(0, 3)
              : [],
            speedFactor: Math.max(0.6, Math.min(1.35, Number(s.speedFactor) || 1)),
            pauseAfterMs: Math.max(0, Math.min(2000, Math.round(Number(s.pauseAfterMs) || 0))),
            emphasis: s.emphasis === "key" || s.emphasis === "slow" ? s.emphasis : "normal",
            highlights: Array.isArray(s.highlights)
              ? s.highlights.filter((h) => h && typeof h.phrase === "string" && s.text.includes(h.phrase))
              : [],
          }))
      : [];

    if (segments.length === 0) {
      return res.status(502).json({ error: "AI 分句结果为空，请检查文稿内容后重试。" });
    }

    return res.json({
      summary: parsed.summary || "已完成智能分段与重点标注。",
      recommendedWpm: Math.max(90, Math.min(340, Math.round(Number(parsed.recommendedWpm) || safeTargetWpm))),
      estimatedSeconds: Math.max(5, Math.round(Number(parsed.estimatedSeconds) || 30)),
      segments,
    });
  } catch (err) {
    console.error("Error in /api/ai/analyze-script:", err);
    const { status, message } = getApiErrorDetails(err);
    return res.status(status).json({ error: message });
  }
});

app.post("/api/ai/detect-speech", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: "未检测到 GEMINI_API_KEY，请在 Settings > Secrets 面板配置。",
      });
    }

    const { transcript, currentIndex = 0, segments = [] } = req.body ?? {};
    if (typeof transcript !== "string" || !transcript.trim() || !Array.isArray(segments) || segments.length === 0) {
      return res.status(400).json({ error: "缺少语音识别文本或提词段落。" });
    }

    const start = Math.max(0, Number(currentIndex) - 2);
    const end = Math.min(segments.length, Number(currentIndex) + 8);
    const windowItems = segments.slice(start, end).map((seg: { text?: string }, offset: number) => ({
      index: start + offset,
      text: String(seg?.text ?? ""),
    }));

    const prompt = [
      `根据演讲者刚说出的语音识别片段，在候选提词句中找出最匹配的句子编号 matchedIndex，并判断提词器滚动速度建议 speedAction（hold=等待/停顿，slow=略减速，steady=保持当前，fast=加快跟进）。`,
      `当前位置：${currentIndex}`,
      `识别片段：${transcript.trim().slice(0, 300)}`,
      `候选提词句：${JSON.stringify(windowItems)}`,
    ].join("\n");

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: prompt,
      store: false,
      generation_config: { thinking_level: "minimal" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            matchedIndex: { type: "integer" },
            confidence: { type: "number" },
            speedAction: { type: "string", enum: ["hold", "slow", "steady", "fast"] },
            reason: { type: "string" },
          },
          required: ["matchedIndex", "confidence", "speedAction", "reason"],
        },
      },
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      return res.status(502).json({ error: "AI 语音匹配未返回结果。" });
    }
    const result = JSON.parse(jsonText);
    return res.json({
      matchedIndex: Math.max(0, Math.min(segments.length - 1, Number(result.matchedIndex) || 0)),
      confidence: Math.max(0, Math.min(1, Number(result.confidence) || 0.5)),
      speedAction: ["hold", "slow", "steady", "fast"].includes(result.speedAction) ? result.speedAction : "steady",
      reason: typeof result.reason === "string" ? result.reason : "",
    });
  } catch (err) {
    console.error("Error in /api/ai/detect-speech:", err);
    const { status, message } = getApiErrorDetails(err);
    return res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname);
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CueLink ESP32 Teleprompter server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
