const INCLUDE_RE = /\{\{>\s*([A-Za-z][\w.-]*)\s*\}\}/g;

export interface ExpandedPromptResult {
  expanded: string;
  missingIncludes: string[];
  cycles: string[];
  estimatedTokens: number;
}

export interface PromptTestResult {
  mode: "llm" | "preview";
  promptName: string;
  expandedPrompt: string;
  missingIncludes: string[];
  cycles: string[];
  estimatedTokens: number;
  latencyMs: number;
  output: string;
  simulatedScore?: number;
  threshold?: number;
  wouldSelect?: boolean;
  model?: string;
}

function estimateTokens(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const rest = text.length - cjk;
  return Math.max(1, Math.round(cjk * 1.15 + rest / 3.8));
}

export function expandPromptTemplate(
  promptName: string,
  prompts: Record<string, string>,
  vars: Record<string, string>,
  overrideContent?: string,
): ExpandedPromptResult {
  const missingIncludes = new Set<string>();
  const cycles = new Set<string>();

  function resolve(name: string, stack: Set<string>, initial?: string): string {
    const raw = initial !== undefined ? initial : prompts[name];
    if (raw === undefined) {
      missingIncludes.add(name);
      return `[缺失引用: ${name}]`;
    }
    if (stack.has(name)) {
      cycles.add(name);
      return `[循环引用: ${name}]`;
    }
    const nextStack = new Set(stack);
    nextStack.add(name);
    return raw.replace(INCLUDE_RE, (_match, refName: string) => resolve(refName, nextStack));
  }

  let expanded = resolve(promptName, new Set<string>(), overrideContent);
  for (const [k, v] of Object.entries(vars)) {
    expanded = expanded.replaceAll(`{{${k}}}`, v);
  }

  return {
    expanded,
    missingIncludes: [...missingIncludes],
    cycles: [...cycles],
    estimatedTokens: estimateTokens(expanded),
  };
}

export interface RunPromptTestParams {
  promptName: string;
  prompts: Record<string, string>;
  overrideContent?: string;
  siteName: string;
  subject: string;
  thresholds: Record<string, number>;
  sampleTitle: string;
  sampleBody: string;
  sampleTier?: string;
  llm?: { apiKey: string; baseUrl: string; model: string } | null;
  fetchImpl?: typeof fetch;
}

export async function runPromptTest(params: RunPromptTestParams): Promise<PromptTestResult> {
  const start = Date.now();
  const tier = params.sampleTier?.trim() || "T2";
  const threshold = params.thresholds[tier] ?? params.thresholds.T2 ?? 75;

  const expandedResult = expandPromptTemplate(
    params.promptName,
    params.prompts,
    {
      siteName: params.siteName,
      subject: params.subject,
    },
    params.overrideContent,
  );

  const userContent = `信源分级：${tier}\n标题：${params.sampleTitle}\n正文：${params.sampleBody}`;
  const totalTokens = expandedResult.estimatedTokens + estimateTokens(userContent);

  if (params.llm?.apiKey && params.llm.baseUrl && params.llm.model) {
    const fetchFn = params.fetchImpl ?? fetch;
    const url = `${params.llm.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const res = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.llm.apiKey}`,
      },
      body: JSON.stringify({
        model: params.llm.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: expandedResult.expanded },
          { role: "user", content: userContent },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`大模型试跑失败（HTTP ${res.status}）：${errText.slice(0, 300)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const output = data.choices?.[0]?.message?.content?.trim() || "（模型未返回文本内容）";
    return {
      mode: "llm",
      promptName: params.promptName,
      expandedPrompt: expandedResult.expanded,
      missingIncludes: expandedResult.missingIncludes,
      cycles: expandedResult.cycles,
      estimatedTokens: data.usage?.total_tokens ?? totalTokens,
      latencyMs: Date.now() - start,
      output,
      threshold,
      model: params.llm.model,
    };
  }

  // Heuristic preview fallback when LLM credentials are not configured on control plane.
  const combined = `${params.sampleTitle} ${params.sampleBody}`.toLowerCase();
  let score = 56;
  if (tier === "T1") score += 10;
  else if (tier === "T1_5") score += 5;

  const positiveHits = ["发布", "正式", "开源", "突破", "处罚", "判决", "财报", "收购", "官方", "基准", "launch", "release", "official"].filter(
    (kw) => combined.includes(kw),
  );
  const negativeHits = ["广告", "软文", "课程", "卖课", "限时优惠", "报名", "荐股", "免费领", "sponsored"].filter((kw) =>
    combined.includes(kw),
  );
  score += Math.min(24, positiveHits.length * 8);
  score -= Math.min(35, negativeHits.length * 14);
  if (params.sampleBody.trim().length >= 80) score += 6;
  score = Math.max(0, Math.min(100, score));

  const wouldSelect = score >= threshold;
  const lines = [
    `【本地模拟试跑 · 未配置 LLM_API_KEY】`,
    `模拟评分：${score} / 100（${tier} 门槛：${threshold}） → 判定：${wouldSelect ? "入选精选" : "未达门槛"}`,
    `正向信号：${positiveHits.length > 0 ? positiveHits.join("、") : "无明显一手/发布词"}`,
    `降权信号：${negativeHits.length > 0 ? negativeHits.join("、") : "无明显营销/软文词"}`,
    `提示词检查：已展开完整引用，预计消耗约 ${totalTokens} tokens${
      expandedResult.missingIncludes.length > 0
        ? `；⚠️ 缺失引用：${expandedResult.missingIncludes.join(", ")}`
        : ""
    }${expandedResult.cycles.length > 0 ? `；⚠️ 循环引用：${expandedResult.cycles.join(", ")}` : ""}`,
  ];

  return {
    mode: "preview",
    promptName: params.promptName,
    expandedPrompt: expandedResult.expanded,
    missingIncludes: expandedResult.missingIncludes,
    cycles: expandedResult.cycles,
    estimatedTokens: totalTokens,
    latencyMs: Date.now() - start,
    output: lines.join("\n"),
    simulatedScore: score,
    threshold,
    wouldSelect,
  };
}

export interface PromptCompareResult {
  baseline: PromptTestResult;
  candidate: PromptTestResult;
  delta: {
    tokensDelta: number;
    latencyDeltaMs: number;
    scoreDelta: number | null;
    decisionChanged: boolean;
  };
}

export interface ComparePromptVariantsParams extends Omit<RunPromptTestParams, "overrideContent"> {
  baselineContent?: string;
  candidateContent: string;
}

export async function comparePromptVariants(params: ComparePromptVariantsParams): Promise<PromptCompareResult> {
  const { baselineContent, candidateContent, ...shared } = params;
  const [baseline, candidate] = await Promise.all([
    runPromptTest({ ...shared, overrideContent: baselineContent }),
    runPromptTest({ ...shared, overrideContent: candidateContent }),
  ]);

  const scoreDelta =
    baseline.simulatedScore !== undefined && candidate.simulatedScore !== undefined
      ? candidate.simulatedScore - baseline.simulatedScore
      : null;

  const decisionChanged =
    baseline.wouldSelect !== undefined &&
    candidate.wouldSelect !== undefined &&
    baseline.wouldSelect !== candidate.wouldSelect;

  return {
    baseline,
    candidate,
    delta: {
      tokensDelta: candidate.estimatedTokens - baseline.estimatedTokens,
      latencyDeltaMs: candidate.latencyMs - baseline.latencyMs,
      scoreDelta,
      decisionChanged,
    },
  };
}
