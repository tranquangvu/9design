import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Effort, ModelRef, ProviderId, ProviderInfo } from "@9design/shared";
import { HOME, type Config } from "./config";

/**
 * Per-model tuning: how hard each model thinks (effort), and how it did in the user's own design
 * eval (`9design eval`), so the picker can say which model designs best for them.
 */

/** The effort levels each provider takes through its public API or CLI flags. Claude Code has none. */
export const PROVIDER_EFFORTS: Partial<Record<ProviderId, Effort[]>> = {
  anthropic: ["low", "medium", "high", "xhigh", "max"],
  openai: ["low", "medium", "high"],
  gemini: ["low", "high"],
  codex: ["low", "medium", "high"],
};

export const modelKey = (ref: ModelRef) => `${ref.provider}/${ref.model}`;

/**
 * The effort a turn on this model uses: the user's choice for it, else the global one, within what
 * the provider takes. Gemini and Codex keep their own default unless the user chose one for the model.
 */
export function effortFor(config: Config, ref: ModelRef): Effort | undefined {
  const levels = PROVIDER_EFFORTS[ref.provider];
  if (!levels) return undefined;
  const chosen = config.modelEffort?.[modelKey(ref)];
  if (!chosen && (ref.provider === "gemini" || ref.provider === "codex")) return undefined;
  return closest(levels, chosen ?? config.effort);
}

/** The highest level a provider takes that is not above the wanted one (xhigh on OpenAI → high). */
export function closest(levels: Effort[], wanted: Effort): Effort {
  const order: Effort[] = ["low", "medium", "high", "xhigh", "max"];
  const rank = order.indexOf(wanted);
  return [...levels].reverse().find((l) => order.indexOf(l) <= rank) ?? levels[0]!;
}

export function setModelEffort(config: Config, ref: ModelRef, effort: Effort | null) {
  const levels = PROVIDER_EFFORTS[ref.provider];
  if (effort && !levels?.includes(effort)) throw new Error(`This model does not take the "${effort}" effort.`);
  const map = { ...config.modelEffort };
  if (effort) map[modelKey(ref)] = effort;
  else delete map[modelKey(ref)];
  config.modelEffort = Object.keys(map).length ? map : undefined;
}

let evalCache: { at: number; scores: Map<string, number> } | null = null;
const EVAL_TTL_MS = 60_000;

/** Average eval score (percent) per model, from the latest run of each model in ~/.9design/evals. */
export async function evalScores(root = join(HOME, "evals")): Promise<Map<string, number>> {
  if (evalCache && Date.now() - evalCache.at < EVAL_TTL_MS && root === join(HOME, "evals")) return evalCache.scores;
  const scores = new Map<string, number>();
  const runs = (await readdir(root).catch(() => [] as string[])).sort().reverse();
  for (const run of runs) {
    try {
      const data = JSON.parse(await readFile(join(root, run, "results.json"), "utf8")) as {
        model: ModelRef | null;
        results: { score?: number; maxScore?: number }[];
      };
      if (!data.model) continue;
      const key = modelKey(data.model);
      if (scores.has(key)) continue; // the newest run of a model counts
      const scored = data.results.filter((r) => typeof r.score === "number" && r.maxScore);
      if (!scored.length) continue;
      const avg = scored.reduce((sum, r) => sum + r.score! / r.maxScore!, 0) / scored.length;
      scores.set(key, Math.round(avg * 100));
    } catch {
      // an incomplete run
    }
  }
  if (root === join(HOME, "evals")) evalCache = { at: Date.now(), scores };
  return scores;
}

/** Adds the user's choices and eval scores to the model lists. */
export async function tuneProviders(config: Config, providers: ProviderInfo[]): Promise<ProviderInfo[]> {
  const scores = await evalScores();
  let best: { key: string; score: number } | null = null;
  for (const p of providers) {
    if (!p.ready) continue;
    for (const m of p.models) {
      const score = scores.get(modelKey({ provider: p.id, model: m.id }));
      if (score !== undefined && (!best || score > best.score))
        best = { key: modelKey({ provider: p.id, model: m.id }), score };
    }
  }
  return providers.map((p) => {
    const efforts = PROVIDER_EFFORTS[p.id];
    return {
      ...p,
      ...(efforts ? { efforts, defaultEffort: closest(efforts, config.effort) } : {}),
      models: p.models.map((m) => {
        const key = modelKey({ provider: p.id, model: m.id });
        const effort = efforts ? config.modelEffort?.[key] : undefined;
        const evalScore = scores.get(key);
        return {
          ...m,
          ...(effort ? { effort } : {}),
          ...(evalScore !== undefined ? { evalScore } : {}),
          ...(best && best.key === key && p.ready ? { bestInEval: true } : {}),
        };
      }),
    };
  });
}
