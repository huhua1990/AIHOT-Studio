import type { SelectionConfig } from "@aihot-studio/bundle-schema";

export interface GoldSample {
  id: string;
  title: string;
  tier: string;
  expectedSelected: boolean;
  score1: number;
  score2: number;
}

export interface TierMetrics {
  total: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface MisclassifiedSample {
  id: string;
  title: string;
  tier: string;
  expectedSelected: boolean;
  predictedSelected: boolean;
  averageScore: number;
  threshold: number;
}

export interface SelectionEvalReport {
  overall: TierMetrics;
  byTier: Record<string, TierMetrics>;
  currentThresholds: Record<string, number>;
  recommendedThresholds: Record<string, number>;
  misclassified: MisclassifiedSample[];
}

export function parseGoldJsonl(text: string): GoldSample[] {
  const lines = text.split(/\r?\n/);
  const samples: GoldSample[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch (err) {
      throw new Error(`Invalid JSON on line ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
    const id = String(obj.id ?? `sample-${i + 1}`);
    const title = String(obj.title ?? id);
    const tier = String(obj.tier ?? "T2");
    const expectedSelected = Boolean(obj.expectedSelected ?? obj.selected);
    const score1 = Number(obj.score1);
    const score2 = Number(obj.score2);
    if (!Number.isFinite(score1) || !Number.isFinite(score2)) {
      throw new Error(`Line ${i + 1} (${id}): score1 and score2 must be valid numbers`);
    }
    samples.push({ id, title, tier, expectedSelected, score1, score2 });
  }
  if (samples.length === 0) {
    throw new Error("Gold JSONL contains no samples");
  }
  return samples;
}

function finalizeMetrics(tp: number, fp: number, tn: number, fn: number): TierMetrics {
  const total = tp + fp + tn + fn;
  const accuracy = total > 0 ? (tp + tn) / total : 0;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    total,
    tp,
    fp,
    tn,
    fn,
    accuracy: round(accuracy),
    precision: round(precision),
    recall: round(recall),
    f1: round(f1),
  };
}

/**
 * Evaluate AIHOT selection thresholds using the engine's exact rule:
 *   predictedSelected = (score1 + score2) >= 2 * threshold
 * Also sweeps candidate thresholds per tier to recommend F1-optimal values.
 */
export function evaluateSelectionThresholds(
  samples: GoldSample[],
  selection: SelectionConfig,
  sweepRange: { min?: number; max?: number; step?: number } = {},
): SelectionEvalReport {
  const minT = sweepRange.min ?? 40;
  const maxT = sweepRange.max ?? 90;
  const step = sweepRange.step ?? 2;

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  const tierCounts = new Map<string, { tp: number; fp: number; tn: number; fn: number }>();
  const samplesByTier = new Map<string, GoldSample[]>();
  const misclassified: MisclassifiedSample[] = [];

  for (const s of samples) {
    const threshold = selection.thresholds[s.tier] ?? selection.thresholds.T2 ?? 76;
    const predicted = s.score1 + s.score2 >= 2 * threshold;
    const avg = (s.score1 + s.score2) / 2;

    if (!tierCounts.has(s.tier)) tierCounts.set(s.tier, { tp: 0, fp: 0, tn: 0, fn: 0 });
    if (!samplesByTier.has(s.tier)) samplesByTier.set(s.tier, []);
    samplesByTier.get(s.tier)!.push(s);
    const tc = tierCounts.get(s.tier)!;

    if (s.expectedSelected && predicted) {
      tp += 1;
      tc.tp += 1;
    } else if (!s.expectedSelected && predicted) {
      fp += 1;
      tc.fp += 1;
      misclassified.push({ id: s.id, title: s.title, tier: s.tier, expectedSelected: false, predictedSelected: true, averageScore: avg, threshold });
    } else if (!s.expectedSelected && !predicted) {
      tn += 1;
      tc.tn += 1;
    } else {
      fn += 1;
      tc.fn += 1;
      misclassified.push({ id: s.id, title: s.title, tier: s.tier, expectedSelected: true, predictedSelected: false, averageScore: avg, threshold });
    }
  }

  const byTier: Record<string, TierMetrics> = {};
  const recommendedThresholds: Record<string, number> = { ...selection.thresholds };

  for (const [tier, tc] of [...tierCounts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    byTier[tier] = finalizeMetrics(tc.tp, tc.fp, tc.tn, tc.fn);
    const group = samplesByTier.get(tier)!;
    let bestT = selection.thresholds[tier] ?? 76;
    let bestF1 = -1;
    let bestAcc = -1;

    for (let t = minT; t <= maxT; t += step) {
      let ctp = 0;
      let cfp = 0;
      let ctn = 0;
      let cfn = 0;
      for (const s of group) {
        const pred = s.score1 + s.score2 >= 2 * t;
        if (s.expectedSelected && pred) ctp += 1;
        else if (!s.expectedSelected && pred) cfp += 1;
        else if (!s.expectedSelected && !pred) ctn += 1;
        else cfn += 1;
      }
      const m = finalizeMetrics(ctp, cfp, ctn, cfn);
      if (m.f1 > bestF1 || (m.f1 === bestF1 && m.accuracy > bestAcc)) {
        bestF1 = m.f1;
        bestAcc = m.accuracy;
        bestT = t;
      }
    }
    recommendedThresholds[tier] = bestT;
  }

  return {
    overall: finalizeMetrics(tp, fp, tn, fn),
    byTier,
    currentThresholds: { ...selection.thresholds },
    recommendedThresholds,
    misclassified,
  };
}
