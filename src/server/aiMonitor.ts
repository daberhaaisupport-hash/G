/**
 * Internal AI performance & error diagnostic monitor.
 * Records tool name, provider, model, start/end timestamps, latency, success, and error code.
 * NEVER records API keys, auth tokens, or sensitive user content.
 */

import type { AiProviderName } from '../utils/aiRouterLogic.ts';

export interface AiDiagnosticEntry {
  id: number;
  toolSlug: string;
  provider: AiProviderName;
  model: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  success: boolean;
  errorCode: string | null;
}

const MAX_DIAGNOSTIC_ENTRIES = 250;
const entries: AiDiagnosticEntry[] = [];
let nextId = 1;

export function recordAiDiagnostic(input: {
  toolSlug: string;
  provider: AiProviderName;
  model: string;
  startedAtMs: number;
  endedAtMs?: number;
  success: boolean;
  errorCode?: string | null;
}): AiDiagnosticEntry {
  const endedAtMs = input.endedAtMs ?? Date.now();
  const durationMs = Math.max(0, endedAtMs - input.startedAtMs);
  const safeErrorCode = input.errorCode
    ? String(input.errorCode)
        .replace(/[^A-Za-z0-9_:-]/g, '_')
        .slice(0, 64)
    : null;

  const entry: AiDiagnosticEntry = {
    id: nextId++,
    toolSlug: input.toolSlug.slice(0, 48),
    provider: input.provider,
    model: input.model.slice(0, 96),
    startedAt: new Date(input.startedAtMs).toISOString(),
    endedAt: new Date(endedAtMs).toISOString(),
    durationMs,
    success: input.success,
    errorCode: input.success ? null : safeErrorCode || 'UNKNOWN_ERROR',
  };

  entries.unshift(entry);
  if (entries.length > MAX_DIAGNOSTIC_ENTRIES) {
    entries.length = MAX_DIAGNOSTIC_ENTRIES;
  }

  // Concise server telemetry log — strictly zero secrets or user payload text
  const statusTag = entry.success ? 'OK' : `ERR:${entry.errorCode}`;
  console.log(
    `[AI-PERF] tool=${entry.toolSlug} provider=${entry.provider} model=${entry.model} duration=${entry.durationMs}ms status=${statusTag}`
  );

  return entry;
}

export function getAiDiagnosticsSnapshot(limit = 100): {
  entries: AiDiagnosticEntry[];
  summary: {
    totalRecorded: number;
    successRate: number;
    avgLatencyMs: number;
    byTool: Record<string, { count: number; avgMs: number; errors: number }>;
  };
} {
  const slice = entries.slice(0, Math.min(Math.max(limit, 1), MAX_DIAGNOSTIC_ENTRIES));
  const total = entries.length;
  let successCount = 0;
  let totalDuration = 0;
  const byToolAcc: Record<string, { count: number; totalMs: number; errors: number }> = {};

  for (const e of entries) {
    if (e.success) successCount += 1;
    totalDuration += e.durationMs;
    if (!byToolAcc[e.toolSlug]) {
      byToolAcc[e.toolSlug] = { count: 0, totalMs: 0, errors: 0 };
    }
    byToolAcc[e.toolSlug].count += 1;
    byToolAcc[e.toolSlug].totalMs += e.durationMs;
    if (!e.success) byToolAcc[e.toolSlug].errors += 1;
  }

  const byTool: Record<string, { count: number; avgMs: number; errors: number }> = {};
  for (const [slug, stats] of Object.entries(byToolAcc)) {
    byTool[slug] = {
      count: stats.count,
      avgMs: stats.count > 0 ? Math.round(stats.totalMs / stats.count) : 0,
      errors: stats.errors,
    };
  }

  return {
    entries: slice,
    summary: {
      totalRecorded: total,
      successRate: total > 0 ? Math.round((successCount / total) * 100) : 100,
      avgLatencyMs: total > 0 ? Math.round(totalDuration / total) : 0,
      byTool,
    },
  };
}
