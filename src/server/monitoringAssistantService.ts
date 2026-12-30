/**
 * DABERHA AI – Admin-Only Smart Monitoring Assistant Service («مساعد المراقبة الذكي»)
 */

import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  buildMonitoringAssistantSystemPrompt,
  buildMonitoringDataBrief,
  formatMonitoringAssistantPrompt,
  rankHighestPriorityIssues,
  sanitizeMonitoringAssistantReply,
  type MonitoringAssistantChatMessage,
  type MonitoringCheckSnapshot,
  type MonitoringSnapshotForAssistant,
} from '../utils/monitoringAssistantLogic.ts';
import { aiMonitoringScheduler } from './aiMonitoringService.ts';
import { executeFreeMultiEngineText } from './freeEngineHub.ts';

const MAX_STORED_MESSAGES = 30;
const MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = 650;

function getAdminHistorySettingKey(adminUserId: number): string {
  return `monitoring_assistant_chat_${adminUserId}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface MonitoringAssistantLiveSummary {
  agentStatus: string;
  intervalMinutes: number;
  isRunning: boolean;
  lastRunCode: string | null;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  checksPassed: number;
  checksTotal: number;
  checksFailed: number;
  totalRuns: number;
  totalErrorsDetected: number;
  totalTicketsCreated: number;
  totalSuggestionsCreated: number;
  totalDuplicatesPrevented: number;
  totalTicketsReopened: number;
  recentServerErrorsCount: number;
  topOpenIssueTitle: string | null;
  topOpenIssueTicketCode: string | null;
  recentMonitoringTickets: Array<{
    id: number;
    ticketCode: string;
    subject: string;
    status: string;
    priority: string;
  }>;
}

export async function loadLiveMonitoringSnapshot(): Promise<{
  snapshot: MonitoringSnapshotForAssistant;
  summary: MonitoringAssistantLiveSummary;
}> {
  const overview = await aiMonitoringScheduler.getAdminOverview();
  const latestRun = overview.recentRuns[0] ?? null;

  let latestRunChecks: MonitoringCheckSnapshot[] = [];
  if (latestRun) {
    try {
      const detail = await aiMonitoringScheduler.getRunDetail(latestRun.id);
      if (detail?.checks && Array.isArray(detail.checks)) {
        latestRunChecks = detail.checks.map((c) => ({
          category: c.category,
          name: c.name,
          target: c.target,
          passed: Boolean(c.passed),
          statusCode: c.statusCode ?? null,
          latencyMs: typeof c.latencyMs === 'number' ? c.latencyMs : null,
          detail: c.detail ?? null,
        }));
      }
    } catch {
      latestRunChecks = [];
    }
  }

  const snapshot: MonitoringSnapshotForAssistant = {
    agent: {
      agentName: overview.agent.agentName,
      status: overview.agent.status,
      intervalMinutes: overview.agent.intervalMinutes,
      isRunning: Boolean(overview.agent.isRunning),
      lastRunAt: overview.agent.lastRunAt,
      nextRunAt: overview.agent.nextRunAt,
      lastRunStatus: overview.agent.lastRunStatus,
      lastError: overview.agent.lastError,
      consecutiveFailures: overview.agent.consecutiveFailures,
      totalRuns: overview.agent.totalRuns,
      totalErrorsDetected: overview.agent.totalErrorsDetected,
      totalTicketsCreated: overview.agent.totalTicketsCreated,
      totalSuggestionsCreated: overview.agent.totalSuggestionsCreated,
      totalDuplicatesPrevented: overview.agent.totalDuplicatesPrevented,
      totalTicketsReopened: overview.agent.totalTicketsReopened,
      baghdadNow: overview.agent.baghdadNow,
    },
    recentRuns: overview.recentRuns,
    latestRunChecks,
    trackedIssues: overview.trackedIssues,
    recentFindings: overview.recentFindings,
    createdTickets: overview.createdTickets,
    recentServerErrorsCount: overview.recentServerErrorsCount,
  };

  const rankedOpen = rankHighestPriorityIssues(overview.trackedIssues);
  const topOpen = rankedOpen[0] ?? null;

  const summary: MonitoringAssistantLiveSummary = {
    agentStatus: overview.agent.status,
    intervalMinutes: overview.agent.intervalMinutes,
    isRunning: Boolean(overview.agent.isRunning),
    lastRunCode: latestRun?.runCode ?? null,
    lastRunAt: overview.agent.lastRunAt ? new Date(overview.agent.lastRunAt).toISOString() : null,
    lastRunStatus: overview.agent.lastRunStatus ?? null,
    checksPassed: latestRun?.checksPassed ?? 0,
    checksTotal: latestRun?.checksTotal ?? 0,
    checksFailed: latestRun?.checksFailed ?? 0,
    totalRuns: overview.agent.totalRuns,
    totalErrorsDetected: overview.agent.totalErrorsDetected,
    totalTicketsCreated: overview.agent.totalTicketsCreated,
    totalSuggestionsCreated: overview.agent.totalSuggestionsCreated,
    totalDuplicatesPrevented: overview.agent.totalDuplicatesPrevented,
    totalTicketsReopened: overview.agent.totalTicketsReopened,
    recentServerErrorsCount: overview.recentServerErrorsCount,
    topOpenIssueTitle: topOpen?.title ?? null,
    topOpenIssueTicketCode: topOpen?.supportTicketCode ?? null,
    recentMonitoringTickets: overview.createdTickets.slice(0, 8).map((t) => ({
      id: t.id,
      ticketCode: t.ticketCode,
      subject: t.subject,
      status: t.status,
      priority: t.priority,
    })),
  };

  return { snapshot, summary };
}

export async function getAdminMonitoringChatHistory(
  adminUserId: number
): Promise<MonitoringAssistantChatMessage[]> {
  const key = getAdminHistorySettingKey(adminUserId);
  try {
    const [row] = await db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, key))
      .limit(1);
    if (!row?.value) return [];
    const parsed = JSON.parse(row.value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is MonitoringAssistantChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as MonitoringAssistantChatMessage).id === 'string' &&
          ((m as MonitoringAssistantChatMessage).role === 'admin' ||
            (m as MonitoringAssistantChatMessage).role === 'assistant') &&
          typeof (m as MonitoringAssistantChatMessage).content === 'string'
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

async function saveAdminMonitoringChatHistory(
  adminUserId: number,
  messages: MonitoringAssistantChatMessage[]
): Promise<void> {
  const key = getAdminHistorySettingKey(adminUserId);
  const trimmed = messages.slice(-MAX_STORED_MESSAGES);
  const serialized = JSON.stringify(trimmed);
  const now = new Date();

  await db
    .insert(siteSettings)
    .values({
      key,
      value: serialized,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: serialized,
        updatedAt: now,
      },
    });
}

export async function clearAdminMonitoringChatHistory(adminUserId: number): Promise<void> {
  const key = getAdminHistorySettingKey(adminUserId);
  await db.delete(siteSettings).where(eq(siteSettings.key, key));
}

export async function sendAdminMonitoringAssistantMessage(params: {
  adminUserId: number;
  adminName: string;
  question: string;
}): Promise<{
  userMessage: MonitoringAssistantChatMessage;
  assistantMessage: MonitoringAssistantChatMessage;
  history: MonitoringAssistantChatMessage[];
  summary: MonitoringAssistantLiveSummary;
  modelUsed: string;
  providerUsed: string;
}> {
  const [{ snapshot, summary }, existingHistory] = await Promise.all([
    loadLiveMonitoringSnapshot(),
    getAdminMonitoringChatHistory(params.adminUserId),
  ]);

  const dataBrief = buildMonitoringDataBrief(snapshot);
  const systemInstruction = buildMonitoringAssistantSystemPrompt(params.adminName);
  const prompt = formatMonitoringAssistantPrompt({
    dataBrief,
    history: existingHistory,
    latestQuestion: params.question,
  });

  let replyText = '';
  let modelUsed = '';
  let providerUsed = '';
  const failedModels: string[] = [];
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const result = await executeFreeMultiEngineText({
        engine: 'auto',
        mode: attempt === 1 ? 'auto' : 'flash',
        toolSlug: 'monitoring_admin_assistant',
        systemInstruction,
        prompt,
        timeoutMs: 22_000,
        excludeModels: failedModels.length > 0 ? failedModels : undefined,
        allowFallbackAcrossEngines: true,
      });

      const cleaned = sanitizeMonitoringAssistantReply(result.text);
      if (!cleaned) {
        if (result.actualModelId) failedModels.push(result.actualModelId);
        throw new Error('EMPTY_MONITORING_ASSISTANT_REPLY');
      }

      replyText = cleaned;
      modelUsed = result.actualModelId;
      providerUsed = result.backingProvider;
      break;
    } catch (err) {
      lastError = err;
      console.warn(
        `[Monitoring Assistant] Attempt ${attempt}/${MAX_RETRIES} failed:`,
        err instanceof Error ? err.message : String(err)
      );
      if (attempt < MAX_RETRIES) {
        await delay(RETRY_BACKOFF_MS * attempt);
      }
    }
  }

  if (!replyText) {
    const err = new Error(
      'تعذّر الاتصال بمحرك الذكاء الاصطناعي المجاني حالياً بعد محاولتين. يرجى المحاولة مرة أخرى بعد لحظات.'
    ) as Error & { statusCode?: number; cause?: unknown };
    err.statusCode = 503;
    err.cause = lastError;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const userMessage: MonitoringAssistantChatMessage = {
    id: `adm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    role: 'admin',
    content: params.question.trim(),
    createdAt: nowIso,
  };
  const assistantMessage: MonitoringAssistantChatMessage = {
    id: `mon_${Date.now() + 1}_${crypto.randomBytes(3).toString('hex')}`,
    role: 'assistant',
    content: replyText,
    createdAt: new Date().toISOString(),
    modelUsed,
    providerUsed,
  };

  const nextHistory = [...existingHistory, userMessage, assistantMessage].slice(-MAX_STORED_MESSAGES);
  await saveAdminMonitoringChatHistory(params.adminUserId, nextHistory);

  return {
    userMessage,
    assistantMessage,
    history: nextHistory,
    summary,
    modelUsed,
    providerUsed,
  };
}
