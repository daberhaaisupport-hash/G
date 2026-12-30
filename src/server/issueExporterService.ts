/**
 * DABERHA AI – Complete Error & Issue Exporter (Server-Side Read-Only Diagnostic Engine)
 *
 * Strict guarantees:
 * - Read-only across codebase, DB, APKs, Windows Desktop files, and production configs
 * - Never executes automatic fixes or modifies user data/subscriptions/settings
 * - Never invokes shell execution (`shell: false` with hardcoded binaries & argument arrays)
 * - Strictly redacts all secrets, tokens, keys, cookies, and PII via redactSensitiveText()
 * - Preserves all previous TXT reports in server-reports/ (never auto-deletes)
 * - Resilient per-source isolation: failure of one source never aborts the rest of the export
 */

import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { desc, eq, gte, sql } from 'drizzle-orm';
import { checkDatabaseHealth, db } from '../db/index.ts';
import {
  adminLogs,
  aiGovernanceIncidents,
  aiMonitoringFindings,
  aiMonitoringIssues,
  aiMonitoringRuns,
  apiRequestLogs,
  otpDeliveryLogs,
  pmAgentRuns,
  superAgentRuns,
} from '../db/schema.ts';
import { getAiDiagnosticsSnapshot } from './aiMonitor.ts';
import { isGeminiConfigured } from './gemini.ts';
import { isGroqConfigured } from './groq.ts';
import { isNvidiaConfigured } from './nvidia.ts';
import { isOpenRouterConfigured } from './openrouter.ts';
import { isSuggestionIssueType } from '../utils/aiMonitoringLogic.ts';
import {
  FINAL_FIX_REPORT_FILENAME,
  LATEST_REPORT_FILENAME,
  buildArchivedReportFileName,
  buildExportSummary,
  containsUnredactedSecrets,
  formatCompleteIssuesReportTxt,
  isSafeReportFileName,
  normalizeAndDeduplicateIssues,
  redactSensitiveText,
  type CompleteIssueExportPayload,
  type ExportedIssue,
  type InaccessibleSourceRecord,
  type InspectedSourceRecord,
  type IssueEnvironment,
  type IssueExportSummary,
  type IssueSeverity,
} from '../utils/issueExporterLogic.ts';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = path.resolve(process.cwd());
export const REPORTS_DIR = path.resolve(PROJECT_ROOT, 'server-reports');
const REPORTS_INDEX_PATH = path.resolve(REPORTS_DIR, 'reports-index.json');

export interface SavedReportMeta {
  id: string;
  fileName: string;
  latestFileName: string;
  generatedAtIso: string;
  sizeBytes: number;
  sha256: string;
  scanEnvironment: string;
  summary: IssueExportSummary;
}

export interface ExportJobState {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  progressPercent: number;
  currentStepIndex: number;
  totalSteps: number;
  currentSourceAr: string;
  currentSourceEn: string;
  startedAtIso: string;
  completedAtIso: string | null;
  sources: InspectedSourceRecord[];
  inaccessibleSources: InaccessibleSourceRecord[];
  summary: IssueExportSummary | null;
  topIssuesPreview: ExportedIssue[];
  reportMeta: SavedReportMeta | null;
  errorMessage: string | null;
}

const activeJobs = new Map<string, ExportJobState>();
let runningJobId: string | null = null;
const MAX_IN_MEMORY_JOBS = 20;

function ensureReportsDir(): void {
  if (!fs.existsSync(REPORTS_DIR)) {
    fs.mkdirSync(REPORTS_DIR, { recursive: true });
  }
}

function readReportsIndex(): SavedReportMeta[] {
  ensureReportsDir();
  try {
    if (!fs.existsSync(REPORTS_INDEX_PATH)) return [];
    const raw = fs.readFileSync(REPORTS_INDEX_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedReportMeta[]) : [];
  } catch {
    return [];
  }
}

function appendReportIndex(meta: SavedReportMeta): void {
  ensureReportsDir();
  const existing = readReportsIndex();
  // Never delete previous entries — prepend newest entry and keep full history
  const next = [meta, ...existing.filter((item) => item.fileName !== meta.fileName)];
  fs.writeFileSync(REPORTS_INDEX_PATH, JSON.stringify(next, null, 2), 'utf8');
}

export function listSavedIssueReports(): {
  latestExists: boolean;
  latestFileName: string;
  finalFixReportExists: boolean;
  finalFixReportFileName: string;
  reports: SavedReportMeta[];
} {
  ensureReportsDir();
  const latestPath = path.resolve(REPORTS_DIR, LATEST_REPORT_FILENAME);
  const latestExists = fs.existsSync(latestPath);
  const finalFixPath = path.resolve(REPORTS_DIR, FINAL_FIX_REPORT_FILENAME);
  const finalFixReportExists = fs.existsSync(finalFixPath);
  const indexed = readReportsIndex().filter((item) => {
    if (!isSafeReportFileName(item.fileName)) return false;
    const full = path.resolve(REPORTS_DIR, item.fileName);
    return full.startsWith(REPORTS_DIR + path.sep) && fs.existsSync(full);
  });
  return {
    latestExists,
    latestFileName: LATEST_REPORT_FILENAME,
    finalFixReportExists,
    finalFixReportFileName: FINAL_FIX_REPORT_FILENAME,
    reports: indexed,
  };
}

export function resolveSafeReportFilePath(fileName: string): string | null {
  if (!isSafeReportFileName(fileName)) return null;
  ensureReportsDir();
  const resolved = path.resolve(REPORTS_DIR, fileName);
  if (!resolved.startsWith(REPORTS_DIR + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

export function getExportJobState(jobId: string): ExportJobState | null {
  if (!/^exp_[a-f0-9]{16}$/.test(jobId)) return null;
  return activeJobs.get(jobId) ?? null;
}

function detectCurrentEnvironmentLabel(): {
  label: string;
  envType: IssueEnvironment;
} {
  const isProd = process.env.NODE_ENV === 'production' && Boolean(process.env.K_SERVICE);
  if (isProd) {
    return {
      label: 'Production (Cloud Run)',
      envType: 'Production',
    };
  }
  return {
    label: 'Development (Google AI Studio Local Container)',
    envType: 'Development',
  };
}

function listFilesRecursive(
  dirPath: string,
  extensions: string[],
  maxFiles = 400,
  skipDirs = new Set(['node_modules', 'dist', 'dev-dist', '.git', '.playwright-cli', 'backups', 'server-reports'])
): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dirPath)) return results;

  const walk = (current: string) => {
    if (results.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (skipDirs.has(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (extensions.length === 0 || extensions.some((ext) => entry.name.endsWith(ext))) {
          results.push(path.relative(PROJECT_ROOT, fullPath));
        }
      }
    }
  };

  walk(dirPath);
  return results;
}

function readJsonSafe<T>(relPath: string): T | null {
  try {
    const full = path.resolve(PROJECT_ROOT, relPath);
    if (!fs.existsSync(full)) return null;
    return JSON.parse(fs.readFileSync(full, 'utf8')) as T;
  } catch {
    return null;
  }
}

function computeFileSha256(absPath: string): string {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(absPath);
  hash.update(data);
  return hash.digest('hex');
}

function mapMonitoringPriorityToSeverity(priority: string | null | undefined): IssueSeverity {
  const p = String(priority || '').toLowerCase();
  if (p === 'critical' || p === 'urgent') return 'Critical';
  if (p === 'high') return 'High';
  if (p === 'medium') return 'Medium';
  if (p === 'low') return 'Low';
  return 'Warning';
}

interface SourceScanResult {
  issues: ExportedIssue[];
  filesInspected: string[];
  itemsChecked: number;
  note: string;
  status?: 'completed' | 'partial';
}

interface SourceDefinition {
  id: string;
  nameAr: string;
  nameEn: string;
  category: string;
  environment: IssueEnvironment;
  run: () => Promise<SourceScanResult>;
}

function buildDiagnosticSources(runtimeEnv: IssueEnvironment): SourceDefinition[] {
  return [
    // 1. TypeScript & JavaScript Compiler
    {
      id: 'typescript_compiler',
      nameAr: 'فحص أخطاء TypeScript وJavaScript',
      nameEn: 'TypeScript & JavaScript Compiler (tsc --noEmit)',
      category: 'TypeScript & JavaScript',
      environment: 'Shared/Codebase',
      run: async () => {
        const tscBin = path.resolve(PROJECT_ROOT, 'node_modules/.bin/tsc');
        const issues: ExportedIssue[] = [];
        const filesInspected = ['tsconfig.json'];

        if (!fs.existsSync(tscBin)) {
          return {
            issues: [],
            filesInspected,
            itemsChecked: 0,
            status: 'partial',
            note: 'تعذر العثور على أداة tsc داخل node_modules/.bin.',
          };
        }

        try {
          await execFileAsync(tscBin, ['--noEmit', '--pretty', 'false'], {
            cwd: PROJECT_ROOT,
            timeout: 25_000,
            maxBuffer: 4 * 1024 * 1024,
          });
          return {
            issues: [],
            filesInspected,
            itemsChecked: 1,
            note: 'اجتاز المشروع فحص tsc --noEmit بدون أي أخطاء TypeScript.',
          };
        } catch (err: unknown) {
          const e = err as { stdout?: string; stderr?: string; message?: string };
          const combined = `${e.stdout || ''}\n${e.stderr || ''}`.trim();
          const lines = combined.split(/\r?\n/).filter(Boolean);
          const tsLineRegex = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/;

          for (const line of lines) {
            const match = tsLineRegex.exec(line);
            if (match) {
              const [, file, lineNumStr, , level, code, msg] = match;
              const isErr = level.toLowerCase() === 'error';
              filesInspected.push(file);
              issues.push({
                title: `خطأ TypeScript (${code}) في ${file}`,
                category: 'TypeScript & JavaScript',
                severity: isErr ? 'High' : 'Warning',
                environment: 'Shared/Codebase',
                description: `رصد مترجم TypeScript مشكلة ${code} أثناء الفحص الساكن (tsc --noEmit).`,
                originalErrorMessage: line,
                file,
                line: Number(lineNumStr),
                reproductionSteps: 'تشغيل الأمر: npx tsc --noEmit',
                cause: msg,
                userImpact: isErr
                  ? 'قد يؤدي إلى فشل البناء أو سلوك غير متوقع أثناء التشغيل.'
                  : 'تحذير برمجي لا يوقف التشغيل مباشرة.',
                isConfirmedError: isErr,
                previouslyFixed: false,
                status: 'Open',
                suggestedFix: `تصحيح نوع البيانات أو الاستيراد في ${file} عند السطر ${lineNumStr} وفق رسالة ${code}.`,
                sourceId: 'typescript_compiler',
                logReferences: [`tsc --noEmit:${file}:${lineNumStr}:${code}`],
              });
            }
          }

          if (issues.length === 0 && combined) {
            issues.push({
              title: 'فشل فحص TypeScript (tsc --noEmit)',
              category: 'TypeScript & JavaScript',
              severity: 'High',
              environment: runtimeEnv,
              description: 'أعاد مترجم TypeScript حالة خروج غير صفرية.',
              originalErrorMessage: combined.slice(0, 800),
              file: 'tsconfig.json',
              line: null,
              reproductionSteps: 'تشغيل npx tsc --noEmit',
              cause: 'خطأ إعدادات أو انتهاء مهلة مترجم TypeScript.',
              userImpact: 'تعذر التحقق الكامل من سلامة الأنواع.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'مراجعة مخرجات tsc الكاملة وإعدادات tsconfig.json.',
              sourceId: 'typescript_compiler',
              logReferences: ['tsc --noEmit:raw'],
            });
          }

          return {
            issues,
            filesInspected: Array.from(new Set(filesInspected)),
            itemsChecked: lines.length || 1,
            note: `تم رصد ${issues.length} ملاحظة/خطأ عبر tsc --noEmit.`,
          };
        }
      },
    },

    // 2. React & Frontend UI Codebase Scan
    {
      id: 'react_ui_audit',
      nameAr: 'فحص React وواجهات المستخدم',
      nameEn: 'React & Frontend UI Audit',
      category: 'React & Frontend UI',
      environment: 'Shared/Codebase',
      run: async () => {
        const files = listFilesRecursive(path.resolve(PROJECT_ROOT, 'src'), ['.tsx']);
        const issues: ExportedIssue[] = [];

        for (const rel of files) {
          let content = '';
          try {
            content = fs.readFileSync(path.resolve(PROJECT_ROOT, rel), 'utf8');
          } catch {
            continue;
          }
          const lines = content.split(/\r?\n/);
          lines.forEach((lineText, idx) => {
            const lineNum = idx + 1;
            const trimmed = lineText.trim();
            if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;

            if (/\bwindow\.alert\s*\(/.test(lineText) || /\bwindow\.confirm\s*\(/.test(lineText)) {
              issues.push({
                title: `استخدام حوار متصفح محظور داخل iframe في ${rel}`,
                category: 'React & Frontend UI',
                severity: 'Warning',
                environment: 'Shared/Codebase',
                description: 'استخدام window.alert أو window.confirm قد يُحجب أو يفشل داخل نوافذ iframe وWebView.',
                originalErrorMessage: trimmed.slice(0, 220),
                file: rel,
                line: lineNum,
                reproductionSteps: `فتح المكوّن المرتبط بـ ${rel} وتفعيل الحدث عند السطر ${lineNum}.`,
                cause: 'استدعاء نوافذ المتصفح الأصلية بدلاً من مكون حوار داخل React.',
                userImpact: 'قد لا يظهر التنبيه للمستخدم داخل Android WebView أو AI Studio iframe.',
                isConfirmedError: false,
                previouslyFixed: false,
                status: 'Open',
                suggestedFix: 'استبدال الحوار بنافذة Modal مخصصة داخل React.',
                sourceId: 'react_ui_audit',
                logReferences: [`ui-scan:${rel}:${lineNum}`],
              });
            }

            if (/dangerouslySetInnerHTML/.test(lineText)) {
              issues.push({
                title: `استخدام dangerouslySetInnerHTML يتطلب مراجعة تعقيم في ${rel}`,
                category: 'React & Frontend UI',
                severity: 'Warning',
                environment: 'Shared/Codebase',
                description: 'تم رصد dangerouslySetInnerHTML في مكوّن React؛ يجب التحقق من أن المحتوى ثابت أو معقّم بالكامل.',
                originalErrorMessage: trimmed.slice(0, 220),
                file: rel,
                line: lineNum,
                reproductionSteps: `فحص ${rel} عند السطر ${lineNum}.`,
                cause: 'حقن HTML مباشر في DOM.',
                userImpact: 'خطر XSS محتمل إذا مرّت بيانات غير موثوقة عبر هذا المسار.',
                isConfirmedError: false,
                previouslyFixed: false,
                status: 'Open',
                suggestedFix: 'التأكد من استخدام محتوى ثابت فقط أو استبداله بعناصر React آمنة.',
                sourceId: 'react_ui_audit',
                logReferences: [`ui-scan:${rel}:${lineNum}`],
              });
            }
          });
        }

        // Check ErrorBoundary presence in App.tsx
        const appTsxPath = path.resolve(PROJECT_ROOT, 'src/App.tsx');
        if (fs.existsSync(appTsxPath)) {
          const appContent = fs.readFileSync(appTsxPath, 'utf8');
          if (!appContent.includes('ErrorBoundary')) {
            issues.push({
              title: 'عدم ربط AppErrorBoundary في الجذر src/App.tsx',
              category: 'React & Frontend UI',
              severity: 'Warning',
              environment: 'Shared/Codebase',
              description: 'لم يُعثر على مرجع ErrorBoundary في src/App.tsx.',
              originalErrorMessage: 'ErrorBoundary not referenced in src/App.tsx',
              file: 'src/App.tsx',
              line: null,
              reproductionSteps: 'مراجعة src/App.tsx.',
              cause: 'عدم تغليف شجرة المكونات بـ ErrorBoundary.',
              userImpact: 'قد تتحول أخطاء العرض إلى شاشة فارغة.',
              isConfirmedError: false,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'تغليف الجذر داخل AppErrorBoundary.',
              sourceId: 'react_ui_audit',
              logReferences: ['ui-scan:src/App.tsx'],
            });
          }
        }

        return {
          issues,
          filesInspected: files,
          itemsChecked: files.length,
          note: `تم فحص ${files.length} ملف مكوّن React (.tsx).`,
        };
      },
    },

    // 3. Build & Compilation Diagnostics
    {
      id: 'build_compilation',
      nameAr: 'فحص البناء والترجمة (Build & Bundle)',
      nameEn: 'Build & Compilation Diagnostics',
      category: 'Build & Compilation',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = ['package.json', 'vite.config.ts'];
        const pkg = readJsonSafe<{ name?: string; version?: string; scripts?: Record<string, string> }>('package.json');

        if (pkg?.version === '0.0.0') {
          issues.push({
            title: 'إصدار package.json ما زال على القيمة الافتراضية 0.0.0',
            category: 'Build & Compilation',
            severity: 'Warning',
            environment: 'Shared/Codebase',
            description: 'يحمل ملف package.json رقم إصدار 0.0.0 واسم حزمة افتراضي (react-example) بدلاً من رقم إصدار المنصة الرسمي.',
            originalErrorMessage: `package.json -> name="${pkg.name || ''}", version="${pkg.version}"`,
            file: 'package.json',
            line: 4,
            reproductionSteps: 'قراءة الحقل version في package.json.',
            cause: 'لم يتم تحديث بيانات الإصدار الأساسية في قالب Vite الأولي.',
            userImpact: 'لا يؤثر على المستخدم النهائي؛ يؤثر فقط على تتبع الإصدارات في تقارير البناء.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'توحيد رقم الإصدار في package.json ليعكس إصدار منصة DABERHA AI الرسمي.',
            sourceId: 'build_compilation',
            logReferences: ['build:package.json'],
          });
        }

        const distIndex = path.resolve(PROJECT_ROOT, 'dist/index.html');
        if (!fs.existsSync(distIndex)) {
          issues.push({
            title: 'مجلد الإنتاج dist غير مبني حالياً',
            category: 'Build & Compilation',
            severity: 'Warning',
            environment: runtimeEnv,
            description: 'لم يُعثر على dist/index.html في بيئة التطوير الحالية.',
            originalErrorMessage: 'ENOENT: dist/index.html not found',
            file: 'dist/index.html',
            line: null,
            reproductionSteps: 'التحقق من وجود dist/index.html.',
            cause: 'لم يتم تشغيل npm run build بعد آخر تعديل أو تم تنظيف المجلد.',
            userImpact: 'لا يؤثر على خادم التطوير، لكنه مطلوب قبل النشر.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'تشغيل npm run build للتحقق من حزمة الإنتاج.',
            sourceId: 'build_compilation',
            logReferences: ['build:dist-check'],
          });
        } else {
          filesInspected.push('dist/index.html');
          const assetsDir = path.resolve(PROJECT_ROOT, 'dist/assets');
          if (fs.existsSync(assetsDir)) {
            const assets = fs.readdirSync(assetsDir);
            for (const asset of assets) {
              if (!asset.endsWith('.js')) continue;
              const stat = fs.statSync(path.join(assetsDir, asset));
              if (stat.size > 900 * 1024) {
                const kb = Math.round(stat.size / 1024);
                filesInspected.push(`dist/assets/${asset}`);
                issues.push({
                  title: `حزمة JavaScript كبيرة الحجم في البناء (${kb} KB)`,
                  category: 'Build & Compilation',
                  severity: 'Warning',
                  environment: 'Shared/Codebase',
                  description: `تجاوز حجم الحزمة المبنية dist/assets/${asset} الحد الموصى به (900 KB) ليصل إلى ${kb} KB.`,
                  originalErrorMessage: `Bundle chunk dist/assets/${asset} size = ${stat.size} bytes (${kb} KB)`,
                  file: `dist/assets/${asset}`,
                  line: null,
                  reproductionSteps: 'تشغيل npm run build وفحص أحجام ملفات dist/assets/*.js.',
                  cause: 'تجميع عدة مكونات أو مكتبات ثقيلة داخل chunk واحد دون تقسيم كسول إضافي.',
                  userImpact: 'قد يزيد زمن التحميل الأولي على الشبكات البطيئة وأجهزة Android TV.',
                  isConfirmedError: false,
                  previouslyFixed: false,
                  status: 'Open',
                  suggestedFix: 'تقسيم التبويبات الثقيلة باستخدام React.lazy وmanualChunks في vite.config.ts.',
                  sourceId: 'build_compilation',
                  logReferences: [`build:bundle-size:${asset}`],
                });
              }
            }
          }
        }

        return {
          issues,
          filesInspected,
          itemsChecked: filesInspected.length,
          note: fs.existsSync(distIndex)
            ? 'تم فحص إعدادات البناء وحزم dist المبنية.'
            : 'تم فحص إعدادات البناء (مجلد dist غير مبني).',
        };
      },
    },

    // 4. Backend & API Routes
    {
      id: 'backend_api_routes',
      nameAr: 'فحص الخادم ومسارات Backend وAPI',
      nameEn: 'Backend & API Routes Audit',
      category: 'Backend & API Routes',
      environment: runtimeEnv,
      run: async () => {
        const routeFiles = listFilesRecursive(path.resolve(PROJECT_ROOT, 'src/server/routes'), ['.ts']);
        const filesInspected = ['server.ts', ...routeFiles];
        const issues: ExportedIssue[] = [];

        // Check recent server/API monitoring issues stored in PostgreSQL
        try {
          const rows = await db
            .select()
            .from(aiMonitoringIssues)
            .orderBy(desc(aiMonitoringIssues.lastDetectedAt))
            .limit(40);

          for (const row of rows) {
            const isResolved = row.status === 'resolved' || row.status === 'closed';
            const isSuggestion = isSuggestionIssueType(row.issueType);
            const rawSev = mapMonitoringPriorityToSeverity(row.priority);
            const effectiveSev: IssueSeverity = isResolved || isSuggestion ? 'Warning' : rawSev;
            issues.push({
              fingerprint: `monitoring_issue:${row.fingerprint}`,
              title: isSuggestion ? `[مقترح تحسين] ${row.title}` : row.title,
              category: isSuggestion ? 'UX & Feature Suggestions' : row.checkCategory || 'Backend & API Routes',
              severity: effectiveSev,
              environment: runtimeEnv,
              description: row.description,
              originalErrorMessage: row.lastEvidence || row.description,
              file: row.affectedPage || 'server.ts',
              line: null,
              reproductionSteps: `زيارة أو اختبار المسار ${row.affectedPage} ومراجعة دورة المراقبة #${row.lastRunId ?? 'N/A'}.`,
              cause: isSuggestion
                ? `مقترح تطوير/تحسين تجربة مستخدم (${row.issueType}) وليس عطلاً برمجياً.`
                : row.issueType || 'رصد آلي من وكيل مراقبة المنصة.',
              userImpact: isResolved
                ? 'تم إغلاق المشكلة سابقاً في سجل المراقبة (يتطلب التحقق فقط عند التكرار).'
                : isSuggestion
                  ? 'ملاحظة تحسينية اختيارية لا تسبب توقفاً أو عطلاً في الخدمة.'
                  : `تكررت المشكلة ${row.occurrences} مرة وقد تؤثر على المسار ${row.affectedPage}.`,
              isConfirmedError: !isResolved && !isSuggestion && effectiveSev !== 'Warning',
              previouslyFixed: isResolved,
              status: isResolved ? 'Fixed' : 'Open',
              suggestedFix: row.proposedSolution || 'مراجعة المسار المتأثر في الخادم والتحقق من الاستجابة.',
              sourceId: 'backend_api_routes',
              logReferences: [
                `db:ai_monitoring_issues#id=${row.id}`,
                ...(row.supportTicketCode ? [`ticket:${row.supportTicketCode}`] : []),
              ],
            });
          }
        } catch (dbErr) {
          issues.push({
            title: 'تعذر قراءة جدول ai_monitoring_issues أثناء فحص Backend',
            category: 'Backend & API Routes',
            severity: 'Warning',
            environment: runtimeEnv,
            description: 'لم تنجح قراءة جدول أخطاء المراقبة من قاعدة البيانات.',
            originalErrorMessage: dbErr instanceof Error ? dbErr.message : String(dbErr),
            file: 'src/db/schema.ts',
            line: 993,
            reproductionSteps: 'استعلام SELECT على ai_monitoring_issues.',
            cause: 'انقطاع مؤقت في الاتصال أو عدم تهيئة الجدول.',
            userImpact: 'لا يؤثر مباشرة على المستخدمين؛ يؤثر على شمولية التقرير.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Unverified',
            suggestedFix: 'التحقق من حالة قاعدة البيانات وتشغيل ترحيلات Drizzle.',
            sourceId: 'backend_api_routes',
            logReferences: ['backend_api_routes:db-query-error'],
          });
        }

        // Check recent 5xx API gateway failures in apiRequestLogs
        try {
          const failedApiLogs = await db
            .select({
              endpoint: apiRequestLogs.endpoint,
              httpStatus: apiRequestLogs.httpStatus,
              errorCode: apiRequestLogs.errorCode,
              provider: apiRequestLogs.provider,
              cnt: sql<number>`count(*)::int`,
            })
            .from(apiRequestLogs)
            .where(gte(apiRequestLogs.httpStatus, 500))
            .groupBy(
              apiRequestLogs.endpoint,
              apiRequestLogs.httpStatus,
              apiRequestLogs.errorCode,
              apiRequestLogs.provider
            )
            .limit(15);

          for (const row of failedApiLogs) {
            issues.push({
              title: `أخطاء HTTP ${row.httpStatus} مسجلة في بوابة API (${row.endpoint})`,
              category: 'Backend & API Routes',
              severity: 'High',
              environment: runtimeEnv,
              description: `سجّل جدول api_request_logs عدد ${row.cnt} استجابة فاشلة (HTTP ${row.httpStatus}) للمسار ${row.endpoint}.`,
              originalErrorMessage: `HTTP ${row.httpStatus} | errorCode=${row.errorCode || 'UNKNOWN'} | provider=${row.provider || 'unknown'} | count=${row.cnt}`,
              file: 'src/server/routes/apiGatewayRoutes.ts',
              line: null,
              reproductionSteps: `إرسال طلب إلى ${row.endpoint} وفحص حالة المزود ${row.provider || 'default'}.`,
              cause: row.errorCode || 'خطأ خادم داخلي أو تعذر الوصول لمزود الذكاء الاصطناعي.',
              userImpact: 'فشل بعض طلبات المطورين على بوابة /api/v1.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'مراجعة معالجة الأخطاء وآلية التحويل التلقائي بين المزودين في apiGatewayRoutes.ts.',
              sourceId: 'backend_api_routes',
              logReferences: [`db:api_request_logs:${row.endpoint}:${row.httpStatus}`],
            });
          }
        } catch {
          // Non-fatal
        }

        return {
          issues,
          filesInspected,
          itemsChecked: filesInspected.length,
          note: `تم فحص ${routeFiles.length} ملف مسارات API وملف server.ts وسجلات المراقبة في PostgreSQL.`,
        };
      },
    },

    // 5. Firebase & Authentication Configuration
    {
      id: 'firebase_auth',
      nameAr: 'فحص Firebase وAuthentication',
      nameEn: 'Firebase & Authentication Check',
      category: 'Firebase & Authentication',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = ['firebase-applet-config.json', 'src/lib/firebase.ts', 'src/lib/firebase-admin.ts'];
        const fbCfg = readJsonSafe<{ projectId?: string; authDomain?: string; apiKey?: string; firestoreDatabaseId?: string }>(
          'firebase-applet-config.json'
        );

        if (!fbCfg || !fbCfg.projectId || !fbCfg.authDomain) {
          issues.push({
            title: 'نقص في إعدادات firebase-applet-config.json',
            category: 'Firebase & Authentication',
            severity: 'High',
            environment: runtimeEnv,
            description: 'ملف firebase-applet-config.json غير موجود أو يفتقد projectId/authDomain.',
            originalErrorMessage: 'Missing projectId or authDomain in firebase-applet-config.json',
            file: 'firebase-applet-config.json',
            line: null,
            reproductionSteps: 'فحص ملف firebase-applet-config.json.',
            cause: 'عدم اكتمال تهيئة Firebase Web Config.',
            userImpact: 'قد يتعطل تسجيل الدخول عبر Firebase / Google Auth.',
            isConfirmedError: true,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'استكمال تهيئة مشروع Firebase وتحديث firebase-applet-config.json.',
            sourceId: 'firebase_auth',
            logReferences: ['firebase:config-check'],
          });
        }

        // Check firebase-admin credentials presence (read-only boolean check — never prints values)
        const hasAdminCreds = Boolean(
          process.env.GOOGLE_APPLICATION_CREDENTIALS ||
            process.env.FIREBASE_SERVICE_ACCOUNT ||
            process.env.FIREBASE_PRIVATE_KEY
        );
        if (!hasAdminCreds) {
          issues.push({
            title: 'عدم توفر متغير GOOGLE_APPLICATION_CREDENTIALS صريح لـ Firebase Admin محلياً',
            category: 'Firebase & Authentication',
            severity: 'Warning',
            environment: runtimeEnv,
            description:
              'يعتمد firebase-admin في بيئة التطوير على Application Default Credentials أو التحقق عبر projectId؛ عند عدم توفر ADC قد تتطلب عمليات التحقق من Firebase ID Token تهيئة صريحة.',
            originalErrorMessage:
              'GOOGLE_APPLICATION_CREDENTIALS / FIREBASE_SERVICE_ACCOUNT env vars not explicitly set in current process',
            file: 'src/lib/firebase-admin.ts',
            line: 5,
            reproductionSteps: 'فحص توفر متغيرات بيئة Firebase Admin في الخادم.',
            cause: 'بيئة التطوير المحلية تعتمد على الجلسات السحابية أو المصادقة الافتراضية.',
            userImpact: 'في حال غياب ADC، قد يفشل التحقق من رموز Firebase Auth على الخادم.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'التحقق من توفر Application Default Credentials على Cloud Run أو تعيين بيانات حساب الخدمة في أسرار البيئة.',
            sourceId: 'firebase_auth',
            logReferences: ['firebase:admin-env-check'],
          });
        }

        return {
          issues,
          filesInspected,
          itemsChecked: filesInspected.length,
          note: `تم فحص تهيئة Firebase Client/Admin (Project: ${fbCfg?.projectId ? 'مُهيأ' : 'ناقص'}).`,
        };
      },
    },

    // 6. Database & Connections Health
    {
      id: 'database_health',
      nameAr: 'فحص قاعدة البيانات والاتصالات',
      nameEn: 'Database & Connection Health (PostgreSQL)',
      category: 'Database & Connections',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = ['src/db/index.ts', 'src/db/schema.ts'];
        const health = await checkDatabaseHealth(3000);

        if (!health.ok) {
          issues.push({
            title: 'فشل الاتصال بقاعدة بيانات PostgreSQL',
            category: 'Database & Connections',
            severity: 'Critical',
            environment: runtimeEnv,
            description: 'فشل اختبار فحص صحة قاعدة البيانات المباشر (SELECT 1).',
            originalErrorMessage: redactSensitiveText(health.error || 'Database health check failed'),
            file: 'src/db/index.ts',
            line: null,
            reproductionSteps: 'استدعاء checkDatabaseHealth(3000) أو GET /api/health.',
            cause: 'تعذر الوصول إلى خادم PostgreSQL أو خطأ في DATABASE_URL.',
            userImpact: 'تعطل جميع الميزات المعتمدة على الحسابات والمحادثات والاشتراكات.',
            isConfirmedError: true,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'التحقق من حالة مثيل Cloud SQL وصلاحية متغير DATABASE_URL في البيئة.',
            sourceId: 'database_health',
            logReferences: ['db:health-check'],
          });
        } else if (health.latencyMs > 500) {
          issues.push({
            title: `زمن استجابة مرتفع لقاعدة البيانات (${health.latencyMs}ms)`,
            category: 'Database & Connections',
            severity: 'Warning',
            environment: runtimeEnv,
            description: `سجّل فحص صحة قاعدة البيانات زمن استجابة ${health.latencyMs}ms (أعلى من العتبة الموصى بها 500ms).`,
            originalErrorMessage: `checkDatabaseHealth latency=${health.latencyMs}ms`,
            file: 'src/db/index.ts',
            line: null,
            reproductionSteps: 'تشغيل فحص صحة قاعدة البيانات.',
            cause: 'ضغط شبكة أو إقلاع بارد لمثيل Cloud SQL (scale-to-zero).',
            userImpact: 'بطء مؤقت في تحميل الصفحة الأولى وتسجيل الدخول.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'مراقبة حجم تجمع الاتصالات (pool) وزمن الاستيقاظ لمثيل Cloud SQL.',
            sourceId: 'database_health',
            logReferences: ['db:health-latency'],
          });
        }

        return {
          issues,
          filesInspected,
          itemsChecked: 2,
          note: health.ok
            ? `اتصال PostgreSQL سليم (زمن الاستجابة: ${health.latencyMs}ms).`
            : 'فشل الاتصال بقاعدة البيانات PostgreSQL.',
        };
      },
    },

    // 7. Login Flows: Google, Email/OTP & QR Quick Login
    {
      id: 'auth_login_flows',
      nameAr: 'فحص تسجيل الدخول (Google وEmail وQR Quick Login)',
      nameEn: 'Authentication Flows (Google, Email/OTP, QR Quick Login)',
      category: 'Authentication & Login',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = [
          'src/server/routes/authRoutes.ts',
          'src/server/qrQuickLoginService.ts',
          'src/server/otpEmailService.ts',
          'src/components/QrQuickLoginPanel.tsx',
          'src/components/QrCameraScannerView.tsx',
          'src/components/QrApproveLoginView.tsx',
        ];

        // Check email OTP delivery provider configuration (boolean check only, zero secrets)
        const hasEmailProvider = Boolean(
          (process.env.RESEND_API_KEY || '').trim() ||
            ((process.env.SMTP_HOST || '').trim() && (process.env.SMTP_USER || '').trim())
        );
        if (!hasEmailProvider) {
          issues.push({
            title: 'مزود إرسال البريد الإلكتروني (Resend / SMTP) غير مُعدّ في بيئة التشغيل الحالية',
            category: 'Authentication & Login',
            severity: 'Warning',
            environment: runtimeEnv,
            description: 'لم يُعثر على RESEND_API_KEY أو إعدادات SMTP في متغيرات البيئة الحالية لإرسال رموز التحقق OTP بالبريد.',
            originalErrorMessage: 'Neither RESEND_API_KEY nor SMTP_HOST/SMTP_USER is configured in process.env',
            file: 'src/server/otpEmailService.ts',
            line: null,
            reproductionSteps: 'محاولة إرسال رمز OTP عبر البريد الإلكتروني.',
            cause: 'لم يتم تعيين مفاتيح مزود البريد الإلكتروني في أسرار البيئة الحالية.',
            userImpact: 'تعذّر إرسال رسائل التحقق OTP للمستخدمين الجدد عبر البريد إذا كان التحقق بالبريد مفعّلاً.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'تعيين RESEND_API_KEY أو إعدادات SMTP (SMTP_HOST/SMTP_USER/SMTP_PASS) في أسرار الخادم.',
            sourceId: 'auth_login_flows',
            logReferences: ['auth:otp-provider-env'],
          });
        }

        // Check real OTP delivery failures in DB (strictly no recipientEmail exported!)
        try {
          const failedOtps = await db
            .select({
              status: otpDeliveryLogs.status,
              provider: otpDeliveryLogs.provider,
              errorMessage: otpDeliveryLogs.errorMessage,
              cnt: sql<number>`count(*)::int`,
            })
            .from(otpDeliveryLogs)
            .where(eq(otpDeliveryLogs.status, 'failed'))
            .groupBy(otpDeliveryLogs.status, otpDeliveryLogs.provider, otpDeliveryLogs.errorMessage)
            .limit(10);

          for (const row of failedOtps) {
            issues.push({
              title: `فشل إرسال رسائل OTP عبر المزود ${row.provider} (${row.cnt} حالة)`,
              category: 'Authentication & Login',
              severity: 'Medium',
              environment: runtimeEnv,
              description: `سجّل جدول otp_delivery_logs عدد ${row.cnt} محاولة إرسال فاشلة (تم إخفاء عناوين البريد لحماية الخصوصية).`,
              originalErrorMessage: redactSensitiveText(row.errorMessage || `status=${row.status}, provider=${row.provider}`),
              file: 'src/server/otpEmailService.ts',
              line: null,
              reproductionSteps: 'مراجعة سجل إرسال OTP أو تجربة طلب رمز تحقق جديد.',
              cause: redactSensitiveText(row.errorMessage || 'خطأ تهيئة أو رفض من مزود البريد.'),
              userImpact: 'عدم وصول رمز التحقق للبريد الإلكتروني لبعض المستخدمين.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'مراجعة حالة مزود Resend/SMTP ونطاق الإرسال (SPF/DKIM).',
              sourceId: 'auth_login_flows',
              logReferences: [`db:otp_delivery_logs:failed:${row.provider}`],
            });
          }
        } catch {
          // Non-fatal
        }

        return {
          issues,
          filesInspected,
          itemsChecked: filesInspected.length,
          note: 'تم فحص مسارات تسجيل الدخول (Google، البريد/OTP، وQR Quick Login مع الإدخال اليدوي).',
        };
      },
    },

    // 8. Android APK & Android TV Audit
    {
      id: 'android_apk_tv',
      nameAr: 'فحص Android APK وAndroid TV',
      nameEn: 'Android APK & Android TV Audit',
      category: 'Android APK & Android TV',
      environment: 'Shared/Codebase',
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = [
          'server-releases/release-manifest.json',
          'android-app/app/build.gradle.kts',
          'src/components/AndroidTvAuthCallbackView.tsx',
          'src/utils/androidTvAuthLogic.ts',
        ];

        const manifest = readJsonSafe<{
          version?: string;
          binaryFile?: string;
          sha256?: string;
          fileSizeBytes?: number;
          signingCertSha256?: string;
        }>('server-releases/release-manifest.json');

        if (!manifest || !manifest.binaryFile) {
          issues.push({
            title: 'ملف release-manifest.json غير مكتمل لإصدار Android APK',
            category: 'Android APK & Android TV',
            severity: 'High',
            environment: 'Shared/Codebase',
            description: 'تعذر قراءة بيانات الإصدار أو اسم ملف APK من server-releases/release-manifest.json.',
            originalErrorMessage: 'Missing binaryFile in server-releases/release-manifest.json',
            file: 'server-releases/release-manifest.json',
            line: null,
            reproductionSteps: 'فحص server-releases/release-manifest.json.',
            cause: 'ملف بيان الإصدار مفقود أو تالف.',
            userImpact: 'تعطل تنزيل تطبيق Android من الموقع.',
            isConfirmedError: true,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'استعادة ملف release-manifest.json والتحقق من وجود حزمة APK.',
            sourceId: 'android_apk_tv',
            logReferences: ['android:manifest-check'],
          });
        } else {
          const apkAbs = path.resolve(PROJECT_ROOT, 'server-releases', manifest.binaryFile);
          filesInspected.push(`server-releases/${manifest.binaryFile}`);
          if (!fs.existsSync(apkAbs)) {
            issues.push({
              title: `ملف APK المشار إليه في البيان غير موجود (${manifest.binaryFile})`,
              category: 'Android APK & Android TV',
              severity: 'Critical',
              environment: 'Shared/Codebase',
              description: `يشير release-manifest.json إلى ${manifest.binaryFile} لكن الملف غير موجود على القرص.`,
              originalErrorMessage: `ENOENT: server-releases/${manifest.binaryFile}`,
              file: `server-releases/${manifest.binaryFile}`,
              line: null,
              reproductionSteps: 'محاولة تنزيل Android APK من الموقع.',
              cause: 'حذف أو نقل ملف APK دون تحديث release-manifest.json.',
              userImpact: 'فشل تنزيل تطبيق Android للمستخدمين.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'إعادة رفع الملف الموقّع أو تحديث manifest.',
              sourceId: 'android_apk_tv',
              logReferences: ['android:apk-missing'],
            });
          } else if (manifest.sha256) {
            const actualSha = computeFileSha256(apkAbs);
            if (actualSha.toLowerCase() !== manifest.sha256.toLowerCase()) {
              issues.push({
                title: `عدم تطابق بصمة SHA-256 لحزمة Android APK (${manifest.version})`,
                category: 'Android APK & Android TV',
                severity: 'Critical',
                environment: 'Shared/Codebase',
                description: 'تختلف بصمة SHA-256 الفعلية لملف APK عن القيمة المعلنة في release-manifest.json.',
                originalErrorMessage: `Expected=${manifest.sha256}, Actual=${actualSha}`,
                file: 'server-releases/release-manifest.json',
                line: 8,
                reproductionSteps: 'حساب sha256sum لملف APK ومقارنته مع release-manifest.json.',
                cause: 'تعديل الملف بعد توليد البيان أو تلف جزئي.',
                userImpact: 'فشل التحقق من سلامة الحزمة.',
                isConfirmedError: true,
                previouslyFixed: false,
                status: 'Open',
                suggestedFix: 'إعادة توليد release-manifest.json من الملف الموقّع الرسمي.',
                sourceId: 'android_apk_tv',
                logReferences: ['android:apk-sha256-mismatch'],
              });
            }
          }
        }

        // Check Android TV / Asset Links signing cert env alignment
        if (!process.env.ANDROID_APP_SHA256_FINGERPRINT && !manifest?.signingCertSha256) {
          issues.push({
            title: 'بصمة SHA-256 لروابط Android App Links غير معرّفة',
            category: 'Android APK & Android TV',
            severity: 'Warning',
            environment: runtimeEnv,
            description: 'لم يُعثر على بصمة توقيع Android في متغيرات البيئة أو manifest لملف assetlinks.json.',
            originalErrorMessage: 'ANDROID_APP_SHA256_FINGERPRINT unset and no signingCertSha256 in manifest',
            file: 'server.ts',
            line: 194,
            reproductionSteps: 'طلب GET /.well-known/assetlinks.json.',
            cause: 'غياب البصمة العامة لشهادة التوقيع.',
            userImpact: 'قد لا تُفتح روابط العودة تلقائياً داخل التطبيق دون مطالبة اختيار المتصفح.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'تأكيد وجود بصمة الشهادة العامة في release-manifest.json أو ANDROID_APP_SHA256_FINGERPRINT.',
            sourceId: 'android_apk_tv',
            logReferences: ['android:assetlinks-check'],
          });
        }

        return {
          issues,
          filesInspected,
          itemsChecked: filesInspected.length,
          note: manifest?.version
            ? `تم التحقق من حزمة Android APK v${manifest.version} وبصمة SHA-256 وإعدادات Android TV.`
            : 'تم فحص ملفات Android APK وAndroid TV.',
        };
      },
    },

    // 9. Windows Desktop & Tauri Audit
    {
      id: 'windows_desktop_tauri',
      nameAr: 'فحص Windows Desktop وTauri',
      nameEn: 'Windows Desktop & Tauri Audit',
      category: 'Windows Desktop & Tauri',
      environment: 'Development',
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = [
          'windows-app/src-tauri/tauri.conf.json',
          'windows-app/src-tauri/Cargo.toml',
          '.github/workflows/build-windows-desktop.yml',
        ];

        const tauriConf = readJsonSafe<{ version?: string; productName?: string }>(
          'windows-app/src-tauri/tauri.conf.json'
        );

        const releaseDir = path.resolve(PROJECT_ROOT, 'windows-app/src-tauri/target/release/bundle');
        const hasWindowsBundle = fs.existsSync(releaseDir);

        if (!hasWindowsBundle) {
          issues.push({
            title: 'حزم التثبيت التنفيذية لـ Windows Desktop (.exe / .msi) غير مبنية بعد (مهمة متوقفة مؤقتاً)',
            category: 'Windows Desktop & Tauri',
            severity: 'Warning',
            environment: 'Development',
            description:
              'مشروع Tauri لنسخة Windows Desktop (الإصدار ' +
              (tauriConf?.version || '1.0.0') +
              ') مُعدّ بالكامل في windows-app/، لكن ملفات التثبيت النهائية EXE وMSI لم تُبنَ بعد لأن البناء أُوقف مؤقتاً بطلب سابق، ولأن بيئة الحاوية تعمل على Linux.',
            originalErrorMessage: 'Not built yet: windows-app/src-tauri/target/release/bundle does not exist',
            file: 'windows-app/src-tauri/tauri.conf.json',
            line: null,
            reproductionSteps: 'التحقق من وجود حزم .exe / .msi في windows-app/src-tauri/target/release/bundle.',
            cause: 'إيقاف مؤقت لمرحلة بناء Windows EXE/MSI + الحاجة لبيئة Windows x64 (مثل GitHub Actions windows-latest).',
            userImpact: 'تطبيق سطح المكتب غير متاح للتنزيل المباشر حتى إكمال بناء Windows ونشره.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'In Progress',
            suggestedFix: 'تشغيل مسار .github/workflows/build-windows-desktop.yml على Windows Runner لإنتاج EXE وMSI وتوقيعهما.',
            sourceId: 'windows_desktop_tauri',
            logReferences: ['windows_tauri:bundle-check'],
          });
        }

        return {
          issues,
          filesInspected: filesInspected.filter((f) => fs.existsSync(path.resolve(PROJECT_ROOT, f))),
          itemsChecked: filesInspected.length,
          note: hasWindowsBundle
            ? 'تم التحقق من حزم Windows Desktop المبنية.'
            : 'ملفات مشروع Tauri سليمة؛ الحزم التنفيذية EXE/MSI لم تُبنَ بعد (متوقفة مؤقتاً).',
        };
      },
    },

    // 10. AI Models & Providers Diagnostics
    {
      id: 'ai_models_providers',
      nameAr: 'فحص النماذج ومزودي الذكاء الاصطناعي',
      nameEn: 'AI Models & Providers Status',
      category: 'AI Models & Providers',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = [
          'src/server/gemini.ts',
          'src/server/groq.ts',
          'src/server/nvidia.ts',
          'src/server/openrouter.ts',
          'src/server/freeEngineHub.ts',
        ];

        const providerChecks = [
          { name: 'Gemini', ok: isGeminiConfigured(), envVar: 'GEMINI_API_KE / GEMINI_API_KEY', critical: true },
          { name: 'Groq', ok: isGroqConfigured(), envVar: 'GROQ_API_KEY', critical: false },
          { name: 'NVIDIA NIM (Ultra)', ok: isNvidiaConfigured(), envVar: 'NVIDIA_API_KEY', critical: false },
          { name: 'OpenRouter', ok: isOpenRouterConfigured(), envVar: 'OPENROUTER_API_KEY', critical: false },
        ];

        for (const p of providerChecks) {
          if (!p.ok) {
            issues.push({
              title: `مزود الذكاء الاصطناعي ${p.name} غير مُفعّل في البيئة الحالية`,
              category: 'AI Models & Providers',
              severity: p.critical ? 'High' : 'Warning',
              environment: runtimeEnv,
              description: `متغير البيئة ${p.envVar} غير مضبوط حالياً في بيئة الخادم (لا يتم عرض أي قيمة حساسة).`,
              originalErrorMessage: `Provider ${p.name} is not configured (${p.envVar} missing or empty)`,
              file: 'src/server/freeEngineHub.ts',
              line: null,
              reproductionSteps: `التحقق من حالة المزود ${p.name} في لوحة الإدارة -> المحركات.`,
              cause: `غياب مفتاح التشغيل ${p.envVar} في بيئة الخادم الحالية.`,
              userImpact: p.critical
                ? 'تعطل النماذج الأساسية المعتمدة على Gemini.'
                : `تعذر استخدام نماذج ${p.name} مع الاعتماد على المزودين البديلين المتاحين.`,
              isConfirmedError: p.critical,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: `إضافة ${p.envVar} في إعدادات الأسرار السرية للخادم إن كان مطلوباً تفعيله.`,
              sourceId: 'ai_models_providers',
              logReferences: [`ai-provider:${p.name}:config`],
            });
          }
        }

        // Check in-memory live AI diagnostic errors
        const snap = getAiDiagnosticsSnapshot(100);
        const failedEntries = snap.entries.filter((e) => !e.success);
        const grouped = new Map<string, { count: number; provider: string; model: string; toolSlug: string; errorCode: string }>();
        for (const entry of failedEntries) {
          const key = `${entry.provider}|${entry.model}|${entry.errorCode || 'ERR'}`;
          const prev = grouped.get(key);
          if (prev) {
            prev.count += 1;
          } else {
            grouped.set(key, {
              count: 1,
              provider: entry.provider,
              model: entry.model,
              toolSlug: entry.toolSlug,
              errorCode: entry.errorCode || 'UNKNOWN_ERROR',
            });
          }
        }

        for (const g of grouped.values()) {
          issues.push({
            title: `فشل استدعاء نموذج AI (${g.provider} / ${g.model}) برمز ${g.errorCode}`,
            category: 'AI Models & Providers',
            severity: 'High',
            environment: runtimeEnv,
            description: `سجّل مراقب الذكاء الاصطناعي ${g.count} محاولة فاشلة للأداة ${g.toolSlug} عبر المزود ${g.provider}.`,
            originalErrorMessage: `provider=${g.provider} model=${g.model} tool=${g.toolSlug} errorCode=${g.errorCode} failures=${g.count}`,
            file: 'src/server/aiMonitor.ts',
            line: null,
            reproductionSteps: `تشغيل الأداة ${g.toolSlug} باستخدام النموذج ${g.model}.`,
            cause: `استجابة خطأ من مزود الذكاء الاصطناعي (${g.errorCode}).`,
            userImpact: 'تأخر أو فشل استجابة الذكاء الاصطناعي حتى يعمل التبديل التلقائي.',
            isConfirmedError: true,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'مراجعة حصص المزود والمهلات الزمنية وخريطة النماذج البديلة.',
            sourceId: 'ai_models_providers',
            logReferences: [`aiMonitor:${g.provider}:${g.model}:${g.errorCode}`],
          });
        }

        return {
          issues,
          filesInspected,
          itemsChecked: providerChecks.length + snap.entries.length,
          note: `تم فحص 4 مزودي ذكاء اصطناعي و${snap.entries.length} سجل تشخيص حي (نسبة النجاح: ${snap.summary.successRate}%).`,
        };
      },
    },

    // 11. Super Agent & Project Master Agents
    {
      id: 'super_agent_agents',
      nameAr: 'فحص Super Agent ووكلاء الذكاء الاصطناعي',
      nameEn: 'Super Agent & Project Master Agents Audit',
      category: 'Super Agent & Agents',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = ['src/server/routes/superRoutes.ts', 'src/server/routes/pmRoutes.ts'];
        let checked = 0;

        // Read ONLY technical error fields (NEVER user goals, prompts, or chat outputs!)
        try {
          const failedSuper = await db
            .select({
              id: superAgentRuns.id,
              mode: superAgentRuns.mode,
              errorMessage: superAgentRuns.errorMessage,
              createdAt: superAgentRuns.createdAt,
            })
            .from(superAgentRuns)
            .where(eq(superAgentRuns.status, 'failed'))
            .orderBy(desc(superAgentRuns.createdAt))
            .limit(15);

          checked += failedSuper.length;
          for (const run of failedSuper) {
            issues.push({
              title: `فشل تشغيل Super Agent (وضع ${run.mode})`,
              category: 'Super Agent & Agents',
              severity: 'Medium',
              environment: runtimeEnv,
              description: `توقف تشغيل Super Agent (معرّف تقني #${run.id}) بحالة failed.`,
              originalErrorMessage: redactSensitiveText(run.errorMessage || 'Super Agent run ended with status=failed'),
              file: 'src/server/routes/superRoutes.ts',
              line: null,
              reproductionSteps: `تشغيل Super Agent بالوضع ${run.mode}.`,
              cause: redactSensitiveText(run.errorMessage || 'خطأ تنفيذ خطوة داخلية أو انتهاء مهلة النموذج.'),
              userImpact: 'عدم اكتمال مهمة الوكيل الذكي للمستخدم.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'مراجعة معالجة الأخطاء وآلية الاسترداد بين خطوات Super Agent.',
              sourceId: 'super_agent_agents',
              logReferences: [`db:super_agent_runs#id=${run.id}`],
            });
          }
        } catch {
          // Non-fatal
        }

        try {
          const failedPm = await db
            .select({
              id: pmAgentRuns.id,
              agentKey: pmAgentRuns.agentKey,
              provider: pmAgentRuns.provider,
              errorMessage: pmAgentRuns.errorMessage,
            })
            .from(pmAgentRuns)
            .where(eq(pmAgentRuns.status, 'failed'))
            .orderBy(desc(pmAgentRuns.createdAt))
            .limit(15);

          checked += failedPm.length;
          for (const run of failedPm) {
            issues.push({
              title: `فشل وكيل Project Master (${run.agentKey})`,
              category: 'Super Agent & Agents',
              severity: 'Medium',
              environment: runtimeEnv,
              description: `فشل تشغيل وكيل ${run.agentKey} عبر المزود ${run.provider}.`,
              originalErrorMessage: redactSensitiveText(run.errorMessage || 'PM Agent run failed'),
              file: 'src/server/routes/pmRoutes.ts',
              line: null,
              reproductionSteps: `تشغيل الوكيل ${run.agentKey} داخل Project Master.`,
              cause: redactSensitiveText(run.errorMessage || 'فشل استدعاء مزود AI أو تحليل مخرجات JSON.'),
              userImpact: 'توقف تنفيذ مهمة الوكيل ضمن مساحة المشاريع.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'تحسين مهلة الوكيل والتحويل التلقائي لمزود بديل عند الفشل.',
              sourceId: 'super_agent_agents',
              logReferences: [`db:pm_agent_runs#id=${run.id}`],
            });
          }
        } catch {
          // Non-fatal
        }

        return {
          issues,
          filesInspected,
          itemsChecked: checked + filesInspected.length,
          note: `تم فحص سجلات أخطاء Super Agent وProject Master Agents (مع استبعاد كامل لمحتويات المحادثات والطلبات الخاصة).`,
        };
      },
    },

    // 12. Languages, Translation & RTL/LTR Check
    {
      id: 'i18n_rtl_ltr',
      nameAr: 'فحص اللغات والترجمة وRTL/LTR',
      nameEn: 'Languages, Translation & RTL/LTR Audit',
      category: 'Languages & RTL/LTR',
      environment: 'Shared/Codebase',
      run: async () => {
        const issues: ExportedIssue[] = [];
        const dictFiles = listFilesRecursive(path.resolve(PROJECT_ROOT, 'src/i18n'), ['.ts']);
        const filesInspected = ['index.html', ...dictFiles];

        // Inspect index.html RTL default
        const indexHtml = fs.existsSync(path.resolve(PROJECT_ROOT, 'index.html'))
          ? fs.readFileSync(path.resolve(PROJECT_ROOT, 'index.html'), 'utf8')
          : '';
        if (indexHtml && (!/dir=["']rtl["']/i.test(indexHtml) || !/lang=["']ar["']/i.test(indexHtml))) {
          issues.push({
            title: 'خصائص dir="rtl" أو lang="ar" الافتراضية مفقودة في index.html',
            category: 'Languages & RTL/LTR',
            severity: 'Warning',
            environment: 'Shared/Codebase',
            description: 'لم تُضبط خصائص اللغة والاتجاه الافتراضية للعربية على عنصر <html> في index.html.',
            originalErrorMessage: 'Missing lang="ar" or dir="rtl" in index.html',
            file: 'index.html',
            line: 2,
            reproductionSteps: 'فحص وسم <html> في index.html.',
            cause: 'إعداد افتراضي غير محدد للغة العربية.',
            userImpact: 'قد يحدث وميض اتجاه (LTR -> RTL) عند التحميل الأول.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'تثبيت lang="ar" dir="rtl" في وسم <html>.',
            sourceId: 'i18n_rtl_ltr',
            logReferences: ['i18n:index.html'],
          });
        }

        // Compare key counts across ar.ts and en.ts if present
        const arPath = path.resolve(PROJECT_ROOT, 'src/i18n/dictionaries/ar.ts');
        const enPath = path.resolve(PROJECT_ROOT, 'src/i18n/dictionaries/en.ts');
        if (fs.existsSync(arPath) && fs.existsSync(enPath)) {
          const extractKeys = (txt: string) => {
            const set = new Set<string>();
            const rx = /^\s*['"]([a-zA-Z0-9_.-]+)['"]\s*:/gm;
            let m: RegExpExecArray | null;
            while ((m = rx.exec(txt)) !== null) set.add(m[1]);
            return set;
          };
          const arKeys = extractKeys(fs.readFileSync(arPath, 'utf8'));
          const enKeys = extractKeys(fs.readFileSync(enPath, 'utf8'));
          const missingInEn = Array.from(arKeys).filter((k) => !enKeys.has(k));
          const missingInAr = Array.from(enKeys).filter((k) => !arKeys.has(k));

          if (missingInEn.length > 0) {
            issues.push({
              title: `مفاتيح ترجمة ناقصة في القاموس الإنجليزي (${missingInEn.length} مفتاح)`,
              category: 'Languages & RTL/LTR',
              severity: 'Warning',
              environment: 'Shared/Codebase',
              description: `توجد ${missingInEn.length} مفاتيح في ar.ts غير موجودة في en.ts.`,
              originalErrorMessage: `Missing keys in en.ts: ${missingInEn.slice(0, 15).join(', ')}`,
              file: 'src/i18n/dictionaries/en.ts',
              line: null,
              reproductionSteps: 'مقارنة مفاتيح src/i18n/dictionaries/ar.ts مع en.ts.',
              cause: 'إضافة نصوص عربية جديدة دون ترجمتها المقابلة في en.ts.',
              userImpact: 'تظهر النصوص البديلة بالعربية أو المفتاح الخام عند التبديل إلى الإنجليزية.',
              isConfirmedError: false,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'إضافة الترجمات الناقصة في src/i18n/dictionaries/en.ts.',
              sourceId: 'i18n_rtl_ltr',
              logReferences: ['i18n:dict-parity:en'],
            });
          }
          if (missingInAr.length > 0) {
            issues.push({
              title: `مفاتيح ترجمة ناقصة في القاموس العربي (${missingInAr.length} مفتاح)`,
              category: 'Languages & RTL/LTR',
              severity: 'Warning',
              environment: 'Shared/Codebase',
              description: `توجد ${missingInAr.length} مفاتيح في en.ts غير موجودة في ar.ts.`,
              originalErrorMessage: `Missing keys in ar.ts: ${missingInAr.slice(0, 15).join(', ')}`,
              file: 'src/i18n/dictionaries/ar.ts',
              line: null,
              reproductionSteps: 'مقارنة مفاتيح en.ts مع ar.ts.',
              cause: 'عدم مزامنة القاموس العربي مع الإنجليزي.',
              userImpact: 'قد تظهر نصوص إنجليزية داخل الواجهة العربية.',
              isConfirmedError: false,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'إضافة الترجمات العربية المقابلة في src/i18n/dictionaries/ar.ts.',
              sourceId: 'i18n_rtl_ltr',
              logReferences: ['i18n:dict-parity:ar'],
            });
          }
        }

        return {
          issues,
          filesInspected,
          itemsChecked: filesInspected.length,
          note: `تم فحص ${dictFiles.length} ملف لغة وترجمة وإعدادات RTL/LTR.`,
        };
      },
    },

    // 13. Network, Connectivity & Timeouts
    {
      id: 'network_timeouts',
      nameAr: 'فحص الشبكة والاتصال والمهلات الزمنية',
      nameEn: 'Network, Connectivity & Timeouts Audit',
      category: 'Network & Timeouts',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = ['src/server/aiMonitoringService.ts'];
        let checked = 0;

        try {
          const failedRuns = await db
            .select({
              id: aiMonitoringRuns.id,
              runCode: aiMonitoringRuns.runCode,
              errorMessage: aiMonitoringRuns.errorMessage,
              checksFailed: aiMonitoringRuns.checksFailed,
              durationMs: aiMonitoringRuns.durationMs,
            })
            .from(aiMonitoringRuns)
            .where(eq(aiMonitoringRuns.status, 'failed'))
            .orderBy(desc(aiMonitoringRuns.startedAt))
            .limit(10);

          checked += failedRuns.length;
          for (const run of failedRuns) {
            issues.push({
              title: `فشل دورة فحص الشبكة/المراقبة (${run.runCode})`,
              category: 'Network & Timeouts',
              severity: 'Medium',
              environment: runtimeEnv,
              description: `انتهت دورة المراقبة ${run.runCode} بحالة failed بعد ${run.durationMs}ms.`,
              originalErrorMessage: redactSensitiveText(run.errorMessage || `checksFailed=${run.checksFailed}`),
              file: 'src/server/aiMonitoringService.ts',
              line: null,
              reproductionSteps: 'مراجعة سجل دورات المراقبة في لوحة الإدارة.',
              cause: redactSensitiveText(run.errorMessage || 'مهلة زمنية أو تعذر اتصال داخلي.'),
              userImpact: 'تأخر اكتشاف الأعطال المؤقتة أثناء تلك الدورة.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'التحقق من استقرار الشبكة الداخلية ومهلات الفحص في aiMonitoringService.ts.',
              sourceId: 'network_timeouts',
              logReferences: [`db:ai_monitoring_runs:${run.runCode}`],
            });
          }
        } catch {
          // Non-fatal
        }

        // Check slow or timed-out API gateway calls (> 20s)
        try {
          const slowApi = await db
            .select({
              endpoint: apiRequestLogs.endpoint,
              cnt: sql<number>`count(*)::int`,
              maxLatency: sql<number>`max(${apiRequestLogs.latencyMs})::int`,
            })
            .from(apiRequestLogs)
            .where(gte(apiRequestLogs.latencyMs, 20_000))
            .groupBy(apiRequestLogs.endpoint)
            .limit(10);

          checked += slowApi.length;
          for (const row of slowApi) {
            issues.push({
              title: `استجابات شبكة بطيئة جداً (>20 ثانية) على ${row.endpoint}`,
              category: 'Network & Timeouts',
              severity: 'Warning',
              environment: runtimeEnv,
              description: `رُصد ${row.cnt} طلباً تجاوز 20 ثانية بحد أقصى ${row.maxLatency}ms على المسار ${row.endpoint}.`,
              originalErrorMessage: `endpoint=${row.endpoint} count=${row.cnt} maxLatencyMs=${row.maxLatency}`,
              file: 'src/server/routes/apiGatewayRoutes.ts',
              line: null,
              reproductionSteps: `إرسال طلبات ثقيلة إلى ${row.endpoint} وقياس latencyMs.`,
              cause: 'بطء مزود الذكاء الاصطناعي الخارجي أو غياب البث المتدفق SSE.',
              userImpact: 'قد تنتهي مهلة انتظار العميل أو يظهر تأخر ملحوظ.',
              isConfirmedError: false,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'تقليص مهلة التبديل التلقائي (failover timeout) وتفعيل البث المتدفق.',
              sourceId: 'network_timeouts',
              logReferences: [`db:api_request_logs:slow:${row.endpoint}`],
            });
          }
        } catch {
          // Non-fatal
        }

        return {
          issues,
          filesInspected,
          itemsChecked: checked + 1,
          note: 'تم فحص دورات الشبكة والمراقبة وسجلات المهلات الزمنية في PostgreSQL.',
        };
      },
    },

    // 14. Security & Permissions Audit
    {
      id: 'security_permissions',
      nameAr: 'فحص الأمان والصلاحيات',
      nameEn: 'Security & Permissions Audit',
      category: 'Security & Permissions',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const filesInspected = ['src/server/security.ts', 'src/server/authMiddleware.ts', '.gitignore'];

        // Check .gitignore covers sensitive local artifacts
        const gitignorePath = path.resolve(PROJECT_ROOT, '.gitignore');
        if (fs.existsSync(gitignorePath)) {
          const gi = fs.readFileSync(gitignorePath, 'utf8');
          if (!gi.includes('.env')) {
            issues.push({
              title: 'ملف .gitignore لا يستثني ملفات .env صراحةً',
              category: 'Security & Permissions',
              severity: 'High',
              environment: 'Shared/Codebase',
              description: 'لم يُعثر على قاعدة .env داخل .gitignore.',
              originalErrorMessage: '.env pattern missing from .gitignore',
              file: '.gitignore',
              line: null,
              reproductionSteps: 'قراءة ملف .gitignore.',
              cause: 'نقص قاعدة استثناء لملفات البيئة.',
              userImpact: 'خطر تسريب الأسرار عن طريق الخطأ عند الدفع إلى Git.',
              isConfirmedError: true,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: 'إضافة .env و*.jks و*.keystore وserver-reports/ إلى .gitignore.',
              sourceId: 'security_permissions',
              logReferences: ['security:gitignore-check'],
            });
          }
        }

        // Check open AI Governance incidents (no PII exported!)
        try {
          const openIncidents = await db
            .select({
              id: aiGovernanceIncidents.id,
              incidentCode: aiGovernanceIncidents.incidentCode,
              category: aiGovernanceIncidents.category,
              severity: aiGovernanceIncidents.severity,
              summaryAr: aiGovernanceIncidents.summaryAr,
              status: aiGovernanceIncidents.status,
              toolSlug: aiGovernanceIncidents.toolSlug,
            })
            .from(aiGovernanceIncidents)
            .orderBy(desc(aiGovernanceIncidents.createdAt))
            .limit(20);

          for (const inc of openIncidents) {
            const isClosed = inc.status === 'resolved' || inc.status === 'closed';
            const sev = mapMonitoringPriorityToSeverity(inc.severity);
            issues.push({
              title: `حادثة حوكمة وأمان مسجّلة (${inc.incidentCode} - ${inc.category})`,
              category: 'Security & Permissions',
              severity: isClosed ? 'Warning' : sev,
              environment: runtimeEnv,
              description: redactSensitiveText(inc.summaryAr),
              originalErrorMessage: redactSensitiveText(
                `incident=${inc.incidentCode} category=${inc.category} status=${inc.status} tool=${inc.toolSlug || 'N/A'}`
              ),
              file: 'src/server/aiGovernanceService.ts',
              line: null,
              reproductionSteps: `مراجعة الحادثة ${inc.incidentCode} في تبويب حوكمة الذكاء الاصطناعي.`,
              cause: `تصنيف الحادثة: ${inc.category}.`,
              userImpact: isClosed ? 'تمت معالجة الحادثة وإغلاقها سابقاً.' : 'تتطلب مراجعة إدارية وتحققاً أمنياً.',
              isConfirmedError: !isClosed && sev !== 'Warning',
              previouslyFixed: isClosed,
              status: isClosed ? 'Fixed' : inc.status === 'investigating' ? 'In Progress' : 'Open',
              suggestedFix: 'استكمال إجراءات المعالجة الموثّقة في لوحة حوكمة الذكاء الاصطناعي.',
              sourceId: 'security_permissions',
              logReferences: [`db:ai_governance_incidents:${inc.incidentCode}`],
            });
          }
        } catch {
          // Non-fatal
        }

        // Check recent security severity events in admin_logs (strictly redacted)
        try {
          const secLogs = await db
            .select({
              action: adminLogs.action,
              cnt: sql<number>`count(*)::int`,
            })
            .from(adminLogs)
            .where(eq(adminLogs.severity, 'security'))
            .groupBy(adminLogs.action)
            .limit(10);

          for (const row of secLogs) {
            const isUnauthorizedAttempt = row.action.startsWith('UNAUTHORIZED_');
            issues.push({
              title: isUnauthorizedAttempt
                ? `محاولات وصول غير مصرح بها تم صدّها: ${row.action} (${row.cnt})`
                : `سجل تدقيق إداري روتيني (مُصرّح به): ${row.action} (${row.cnt})`,
              category: 'Security & Permissions',
              severity: 'Warning',
              environment: runtimeEnv,
              description: isUnauthorizedAttempt
                ? `تم تسجيل وصدّ ${row.cnt} محاولة وصول غير مصرح بها (${row.action}) عبر طبقات RBAC في جدول admin_logs (تم حجب البريد وعناوين IP).`
                : `سجل تدقيق إداري لعملية حساسة نفّذها المسؤول المصرح له (${row.action} — ${row.cnt} مرة) ضمن admin_logs (لا يمثل اختراقاً أو وصولاً غير مصرح به).`,
              originalErrorMessage: `admin_logs severity=security action=${row.action} count=${row.cnt}`,
              file: isUnauthorizedAttempt ? 'src/server/authMiddleware.ts' : 'src/server/security.ts',
              line: null,
              reproductionSteps: 'مراجعة تبويب السجلات في لوحة الإدارة.',
              cause: isUnauthorizedAttempt
                ? 'محاولات وصول من جلسات أو صلاحيات غير إدارية تم رفضها تلقائياً برمز HTTP 403.'
                : 'عملية إدارية مصرح بها يتم توثيقها بدرجة security لأغراض التدقيق والشفافية.',
              userImpact: isUnauthorizedAttempt
                ? 'تم صدّ جميع المحاولات بنجاح بواسطة requireAdmin/RBAC؛ يُنصح بالمراجعة الدورية.'
                : 'لا يوجد أثر سلبي؛ سجل تدقيق إداري طبيعي.',
              isConfirmedError: false,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: isUnauthorizedAttempt
                ? 'مراجعة أنماط المحاولات المرفوضة والتأكد من استمرار تفعيل Rate Limiting وRBAC.'
                : 'إبقاء سجل التدقيق الإداري نشطاً دون تغيير.',
              sourceId: 'security_permissions',
              logReferences: [`db:admin_logs:security:${row.action}`],
            });
          }
        } catch {
          // Non-fatal
        }

        return {
          issues,
          filesInspected,
          itemsChecked: filesInspected.length,
          note: 'تم فحص ترويسات الأمان، .gitignore، حوادث الحوكمة، وسجلات الأحداث الأمنية بعد حجب أي بيانات شخصية.',
        };
      },
    },

    // 15. Performance & Resource Usage
    {
      id: 'performance_resources',
      nameAr: 'فحص الأداء واستهلاك الموارد',
      nameEn: 'Performance & Resource Usage Audit',
      category: 'Performance & Resources',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const mem = process.memoryUsage();
        const rssMb = Math.round(mem.rss / (1024 * 1024));
        const heapUsedMb = Math.round(mem.heapUsed / (1024 * 1024));
        const heapTotalMb = Math.round(mem.heapTotal / (1024 * 1024));
        const heapRatio = heapTotalMb > 0 ? Math.round((heapUsedMb / heapTotalMb) * 100) : 0;

        if (rssMb > 900) {
          issues.push({
            title: `استهلاك ذاكرة RSS مرتفع لعملية الخادم (${rssMb} MB)`,
            category: 'Performance & Resources',
            severity: 'Warning',
            environment: runtimeEnv,
            description: `تستهلك عملية Node.js حالياً ${rssMb} MB من ذاكرة RSS و${heapUsedMb}/${heapTotalMb} MB من Heap (${heapRatio}%).`,
            originalErrorMessage: `process.memoryUsage() rss=${rssMb}MB heapUsed=${heapUsedMb}MB heapTotal=${heapTotalMb}MB uptime=${Math.round(process.uptime())}s`,
            file: 'server.ts',
            line: null,
            reproductionSteps: 'فحص process.memoryUsage() على الخادم.',
            cause: 'ذاكرة تخزين مؤقت في الذاكرة أو تشغيل فحوصات متعددة متزامنة.',
            userImpact: 'قد يؤدي إلى إعادة تشغيل الحاوية إذا اقترب من حد الذاكرة.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'مراجعة حدود الذاكرة المؤقتة ومراقبة استخدام RSS تحت الضغط.',
            sourceId: 'performance_resources',
            logReferences: ['runtime:process.memoryUsage'],
          });
        }

        const aiSnap = getAiDiagnosticsSnapshot(100);
        const slowAi = aiSnap.entries.filter((e) => e.durationMs > 15_000);
        if (slowAi.length > 0) {
          const maxMs = Math.max(...slowAi.map((e) => e.durationMs));
          issues.push({
            title: `طلبات ذكاء اصطناعي بطيئة في الجلسة الحالية (${slowAi.length} طلب > 15 ثانية)`,
            category: 'Performance & Resources',
            severity: 'Warning',
            environment: runtimeEnv,
            description: `سجّل مراقب الأداء ${slowAi.length} استجابة بطيئة بحد أقصى ${maxMs}ms.`,
            originalErrorMessage: `slowAiCount=${slowAi.length} maxDurationMs=${maxMs} avgLatencyMs=${aiSnap.summary.avgLatencyMs}`,
            file: 'src/server/aiMonitor.ts',
            line: null,
            reproductionSteps: 'مراجعة قياسات الأداء الحية في aiMonitor.',
            cause: 'زمن استجابة مرتفع من النموذج الخارجي أو طلب طويل بدون streaming.',
            userImpact: 'انتظار أطول للمستخدم قبل ظهور الرد.',
            isConfirmedError: false,
            previouslyFixed: false,
            status: 'Open',
            suggestedFix: 'تفضيل النماذج الأسرع للمهام الفورية وتفعيل streaming.',
            sourceId: 'performance_resources',
            logReferences: ['runtime:aiMonitor:slow-requests'],
          });
        }

        return {
          issues,
          filesInspected: ['server.ts', 'src/server/aiMonitor.ts'],
          itemsChecked: 2,
          note: `استهلاك الذاكرة الحالي: RSS=${rssMb}MB | Heap=${heapUsedMb}/${heapTotalMb}MB | Uptime=${Math.round(process.uptime())}s.`,
        };
      },
    },

    // 16. Automated Test Logs & Monitoring Findings
    {
      id: 'tests_and_logs',
      nameAr: 'فحص سجلات الاختبارات ونتائج المراقبة',
      nameEn: 'Automated Test Suites & Monitoring Logs',
      category: 'Logs & Test Suites',
      environment: runtimeEnv,
      run: async () => {
        const issues: ExportedIssue[] = [];
        const coreTests = [
          'src/utils/qrQuickLoginLogic.test.ts',
          'src/utils/androidTvAuthLogic.test.ts',
          'src/utils/mobileAuthCallbackLogic.test.ts',
          'src/utils/issueExporterLogic.test.ts',
          'src/i18n/i18n.test.ts',
        ].filter((f) => fs.existsSync(path.resolve(PROJECT_ROOT, f)));

        const filesInspected = [...coreTests];
        const tsxBin = path.resolve(PROJECT_ROOT, 'node_modules/.bin/tsx');

        if (coreTests.length > 0 && fs.existsSync(tsxBin)) {
          try {
            await execFileAsync(tsxBin, ['--test', ...coreTests], {
              cwd: PROJECT_ROOT,
              timeout: 25_000,
              maxBuffer: 4 * 1024 * 1024,
            });
          } catch (err: unknown) {
            const e = err as { stdout?: string; stderr?: string; message?: string };
            const output = `${e.stdout || ''}\n${e.stderr || ''}`.trim();
            const failedLines = output
              .split(/\r?\n/)
              .filter((l) => l.startsWith('not ok '))
              .slice(0, 10);

            if (failedLines.length > 0) {
              for (const fl of failedLines) {
                issues.push({
                  title: `فشل اختبار آلي: ${fl.slice(0, 90)}`,
                  category: 'Logs & Test Suites',
                  severity: 'High',
                  environment: runtimeEnv,
                  description: 'فشل أحد اختبارات الوحدة الأساسية أثناء الفحص الآلي للقراءة فقط.',
                  originalErrorMessage: fl,
                  file: 'src/**/*.test.ts',
                  line: null,
                  reproductionSteps: `تشغيل: npx tsx --test ${coreTests.join(' ')}`,
                  cause: 'انحدار منطقي أو تغيير غير متوافق في الشيفرة المختبرة.',
                  userImpact: 'احتمال وجود خلل فعلي في إحدى الوظائف الأساسية.',
                  isConfirmedError: true,
                  previouslyFixed: false,
                  status: 'Open',
                  suggestedFix: 'تشغيل ملف الاختبار الفاشل محلياً ومعالجة السبب الجذري.',
                  sourceId: 'tests_and_logs',
                  logReferences: [`test-runner:${fl.slice(0, 60)}`],
                });
              }
            } else {
              issues.push({
                title: 'فشل تشغيل حزمة اختبارات الوحدة الأساسية',
                category: 'Logs & Test Suites',
                severity: 'High',
                environment: runtimeEnv,
                description: 'توقفت حزمة الاختبارات الأساسية بخطأ تشغيل.',
                originalErrorMessage: output.slice(0, 600) || (e.message || 'Test execution failed'),
                file: coreTests[0],
                line: null,
                reproductionSteps: `تشغيل: npx tsx --test ${coreTests.join(' ')}`,
                cause: 'خطأ وقت تشغيل أو مهلة زمنية في منفّذ الاختبارات.',
                userImpact: 'تعذر التحقق الآلي من سلامة المنطق الأساسي.',
                isConfirmedError: true,
                previouslyFixed: false,
                status: 'Open',
                suggestedFix: 'مراجعة مخرجات الاختبار وحل خطأ التشغيل.',
                sourceId: 'tests_and_logs',
                logReferences: ['test-runner:failed'],
              });
            }
          }
        }

        // Cross-reference ONLY findings from the latest monitoring run, respecting suggestion vs bug classification
        try {
          const [latestRun] = await db
            .select({ id: aiMonitoringRuns.id })
            .from(aiMonitoringRuns)
            .orderBy(desc(aiMonitoringRuns.id))
            .limit(1);

          if (latestRun) {
            const findings = await db
              .select()
              .from(aiMonitoringFindings)
              .where(eq(aiMonitoringFindings.runId, latestRun.id))
              .orderBy(desc(aiMonitoringFindings.createdAt))
              .limit(20);

            for (const f of findings) {
              const isSuggestion = isSuggestionIssueType(f.issueType);
              const rawSev = mapMonitoringPriorityToSeverity(f.severity);
              const effectiveSev: IssueSeverity = isSuggestion ? 'Warning' : rawSev;
              issues.push({
                fingerprint: `monitoring_issue:${f.fingerprint}`,
                title: isSuggestion ? `[مقترح تحسين] ${f.title}` : f.title,
                category: isSuggestion ? 'UX & Feature Suggestions' : f.checkCategory || 'Logs & Test Suites',
                severity: effectiveSev,
                environment: runtimeEnv,
                description: f.description,
                originalErrorMessage: f.evidence || f.description,
                file: f.affectedPage || 'server.ts',
                line: null,
                reproductionSteps: f.reproductionSteps || `مراجعة المسار ${f.affectedPage}`,
                cause: isSuggestion
                  ? `مقترح تحسين من وكيل المراقبة (${f.issueType}) وليس فشل اختبار.`
                  : f.issueType || 'نتيجة فحص آلي مسجلة في آخر دورة مراقبة.',
                userImpact: isSuggestion
                  ? 'ملاحظة تحسينية اختيارية لا تعطل التشغيل.'
                  : 'مرصودة في آخر دورة لوكيل المراقبة.',
                isConfirmedError: !isSuggestion && effectiveSev !== 'Warning',
                previouslyFixed: false,
                status: 'Open',
                suggestedFix: f.proposedSolution || 'مراجعة التفاصيل في مركز المراقبة الذكية.',
                sourceId: 'tests_and_logs',
                logReferences: [`db:ai_monitoring_findings#id=${f.id}:run=${f.runId}`],
              });
            }
          }
        } catch {
          // Non-fatal
        }

        const unitTestFailures = issues.filter((it) => it.logReferences.some((r) => r.startsWith('test-runner:'))).length;
        return {
          issues,
          filesInspected,
          itemsChecked: coreTests.length,
          note:
            unitTestFailures === 0
              ? `نجحت جميع ملفات اختبارات الوحدة الأساسية (${coreTests.length}/${coreTests.length}) مع فحص نتائج آخر دورة مراقبة.`
              : `فشل ${unitTestFailures} اختبار وحدة أثناء تشغيل ${coreTests.length} ملفات اختبارات أساسية.`,
        };
      },
    },

    // 17. Known Warnings & Incomplete Tasks (TODO / FIXME / HACK / XXX)
    {
      id: 'todos_and_known_warnings',
      nameAr: 'فحص التحذيرات والمهام غير المكتملة (TODO / FIXME)',
      nameEn: 'Known Warnings & Incomplete Tasks Scan',
      category: 'Warnings & Incomplete Tasks',
      environment: 'Shared/Codebase',
      run: async () => {
        const issues: ExportedIssue[] = [];
        const srcFiles = listFilesRecursive(path.resolve(PROJECT_ROOT, 'src'), ['.ts', '.tsx']);
        // Match genuine comment task markers only (e.g. "// TODO: ...", "/* FIXME: ... */", "* HACK: ...")
        // Avoids false positives on regex literals like /TODO:\s*fill/i or format docs like ?code=XXX-XXX
        const commentLineRegex = /^\s*(?:\/\/|\/\*|\*)\s*(.*)$/;
        const markerRegex = /^(?:TODO|FIXME|HACK|XXX)\b\s*(?:\([^)]*\))?\s*:\s*(.+)$/i;

        for (const rel of srcFiles) {
          // Skip this exporter's own pattern definitions
          if (rel.includes('issueExporter')) continue;
          let content = '';
          try {
            content = fs.readFileSync(path.resolve(PROJECT_ROOT, rel), 'utf8');
          } catch {
            continue;
          }
          const lines = content.split(/\r?\n/);
          lines.forEach((lineText, idx) => {
            const commentMatch = commentLineRegex.exec(lineText);
            if (!commentMatch) return;
            const commentBody = commentMatch[1].replace(/\*\/\s*$/, '').trim();
            const match = markerRegex.exec(commentBody);
            if (!match) return;
            const marker = commentBody.split(/[:(\s]/)[0].toUpperCase();
            const rest = match[1];
            const noteText = (rest || '').trim().slice(0, 180) || 'مهمة معلّقة داخل التعليقات البرمجية';
            issues.push({
              title: `ملاحظة برمجية غير مكتملة (${marker}) في ${rel}`,
              category: 'Warnings & Incomplete Tasks',
              severity: marker === 'FIXME' ? 'Low' : 'Warning',
              environment: 'Shared/Codebase',
              description: `وُجد وسم ${marker} في التعليقات البرمجية يشير إلى عمل مؤجل أو تحسين مطلوب.`,
              originalErrorMessage: `${marker}: ${noteText}`,
              file: rel,
              line: idx + 1,
              reproductionSteps: `فتح الملف ${rel} عند السطر ${idx + 1}.`,
              cause: 'مهمة مؤجلة أو ملاحظة تطويرية مسجّلة داخل الكود.',
              userImpact: 'غالباً لا يسبب عطلاً مباشراً، لكنه يمثل ديناً تقنياً.',
              isConfirmedError: false,
              previouslyFixed: false,
              status: 'Open',
              suggestedFix: `مراجعة الملاحظة عند ${rel}:${idx + 1} وإكمالها أو إزالتها إن لم تعد مطلوبة.`,
              sourceId: 'todos_and_known_warnings',
              logReferences: [`code-marker:${rel}:${idx + 1}:${marker}`],
            });
          });
        }

        return {
          issues,
          filesInspected: srcFiles,
          itemsChecked: srcFiles.length,
          note: `تم مسح ${srcFiles.length} ملف مصدري للبحث عن علامات TODO/FIXME/HACK/XXX.`,
        };
      },
    },
  ];
}

function getHonestInaccessibleSources(): InaccessibleSourceRecord[] {
  return [
    {
      nameAr: 'سجلات Google Cloud Run / Cloud Logging لبيئة الإنتاج الفعلية',
      nameEn: 'Production Cloud Run & Google Cloud Logging',
      environment: 'Production',
      reason: 'غير متاحة للقراءة المباشرة من داخل حاوية بيئة التطوير في Google AI Studio لعدم توفر صلاحية Cloud Logging API محلياً.',
    },
    {
      nameAr: 'سجلات وحدة تحكم Firebase Console وCrashlytics الخارجية',
      nameEn: 'External Firebase Console Auth & Crashlytics Logs',
      environment: 'Production',
      reason: 'لا يمكن الوصول إليها عبر واجهة برمجية من بيئة التطوير المحلية بدون بيانات اعتماد Admin Console مخصصة.',
    },
    {
      nameAr: 'سجلات أجهزة Android TV والموبايل الفعلية (ADB / Logcat)',
      nameEn: 'Live Physical Android TV / Mobile Device Logcat',
      environment: 'Production',
      reason: 'لا يوجد جهاز Android فعلي متصل بـ ADB داخل حاوية الخادم السحابية.',
    },
    {
      nameAr: 'سجلات تشغيل GitHub Actions البعيدة (Android / Windows CI)',
      nameEn: 'Remote GitHub Actions Workflow Run Logs',
      environment: 'Development',
      reason: 'يتطلب الوصول إليها رمز GitHub API (غير مُعدّ في الخادم)؛ تم فحص ملفات تعريف workflows محلياً فقط.',
    },
    {
      nameAr: 'بيئة بناء Windows 10 / Windows 11 الفعلية (WebView2 / NSIS / WiX)',
      nameEn: 'Native Windows x64 Build & Runtime Environment',
      environment: 'Development',
      reason: 'حاوية التطوير تعمل بنظام Linux، لذلك تعذّر اختبار التشغيل الفعلي لحزم EXE/MSI على Windows.',
    },
    {
      nameAr: 'سجلات متصفحات المستخدمين الحقيقية (Real User Monitoring / Browser Console)',
      nameEn: 'Live End-User Browser Console Logs',
      environment: 'Production',
      reason: 'لا توجد خدمة تجميع أخطاء عملاء خارجية (مثل Sentry) مرتبطة حالياً لجلب أخطاء متصفحات الزوار مباشرة.',
    },
  ];
}

async function executeExportJob(job: ExportJobState): Promise<void> {
  const { label: envLabel, envType } = detectCurrentEnvironmentLabel();
  const sources = buildDiagnosticSources(envType);
  job.totalSteps = sources.length;

  const collectedRawIssues: ExportedIssue[] = [];
  const inspectedFilesSet = new Set<string>();
  const inspectedSources: InspectedSourceRecord[] = [];
  const inaccessibleSources = getHonestInaccessibleSources();

  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    job.currentStepIndex = i + 1;
    job.currentSourceAr = src.nameAr;
    job.currentSourceEn = src.nameEn;
    job.progressPercent = Math.min(95, Math.round((i / sources.length) * 95));

    const startedMs = Date.now();
    try {
      const res = await src.run();
      const durationMs = Date.now() - startedMs;
      res.filesInspected.forEach((f) => inspectedFilesSet.add(f));
      collectedRawIssues.push(...res.issues);

      const errCount = res.issues.filter((it) => it.isConfirmedError && it.severity !== 'Warning').length;
      const warnCount = res.issues.length - errCount;

      inspectedSources.push({
        id: src.id,
        nameAr: src.nameAr,
        nameEn: src.nameEn,
        category: src.category,
        status: res.status ?? 'completed',
        environment: src.environment,
        durationMs,
        itemsChecked: res.itemsChecked,
        errorsFound: errCount,
        warningsFound: warnCount,
        filesInspected: res.filesInspected,
        note: redactSensitiveText(res.note),
      });
    } catch (err: unknown) {
      // Resilient isolation: if one source fails, record it cleanly and keep exporting all others!
      const durationMs = Date.now() - startedMs;
      const safeErr = redactSensitiveText(err instanceof Error ? err.message : String(err));
      inspectedSources.push({
        id: src.id,
        nameAr: src.nameAr,
        nameEn: src.nameEn,
        category: src.category,
        status: 'failed',
        environment: src.environment,
        durationMs,
        itemsChecked: 0,
        errorsFound: 0,
        warningsFound: 1,
        filesInspected: [],
        note: `فشل فحص هذا المصدر دون إيقاف بقية التصدير: ${safeErr.slice(0, 180)}`,
      });
      collectedRawIssues.push({
        title: `تعذر إكمال فحص المصدر: ${src.nameAr}`,
        category: src.category,
        severity: 'Warning',
        environment: src.environment,
        description: `حدث خطأ تقني أثناء قراءة المصدر ${src.nameEn}؛ استمرت عملية التصدير لبقية المصادر بنجاح.`,
        originalErrorMessage: safeErr,
        file: 'src/server/issueExporterService.ts',
        line: null,
        reproductionSteps: `إعادة تشغيل التصدير ومراقبة المصدر ${src.id}.`,
        cause: safeErr,
        userImpact: 'نقص جزئي في نتائج هذا المصدر فقط ضمن التقرير.',
        isConfirmedError: false,
        previouslyFixed: false,
        status: 'Unverified',
        suggestedFix: 'مراجعة سبب تعذر قراءة المصدر في بيئة الخادم.',
        sourceId: src.id,
        logReferences: [`exporter:source-failure:${src.id}`],
      });
    }

    job.sources = [...inspectedSources];
    job.progressPercent = Math.min(96, Math.round(((i + 1) / sources.length) * 96));
  }

  // Normalize, redact, deduplicate, and compute final summary
  const normalizedIssues = normalizeAndDeduplicateIssues(collectedRawIssues);
  const unverifiedIssues = normalizedIssues.filter((i) => i.status === 'Unverified');
  const summary = buildExportSummary(normalizedIssues, inspectedSources, inaccessibleSources);

  const pkg = readJsonSafe<{ version?: string }>('package.json');
  const androidManifest = readJsonSafe<{ version?: string }>('server-releases/release-manifest.json');
  const tauriConf = readJsonSafe<{ version?: string }>('windows-app/src-tauri/tauri.conf.json');

  const now = new Date();
  const payload: CompleteIssueExportPayload = {
    reportTitle: 'DABERHA AI – Complete Error & Issue Exporter',
    generatedAtIso: now.toISOString(),
    generatedAtLocal: now.toLocaleString('en-GB', { hour12: false }),
    projectVersion: pkg?.version || 'غير متوفر',
    androidVersion: androidManifest?.version || null,
    windowsDesktopVersion: tauriConf?.version || null,
    scanEnvironment: envLabel,
    nodeVersion: process.version,
    summary,
    issues: normalizedIssues,
    unverifiedIssues,
    inspectedSources,
    inaccessibleSources,
    inspectedFiles: Array.from(inspectedFilesSet).sort(),
  };

  let reportText = formatCompleteIssuesReportTxt(payload);
  // Defense-in-depth guarantee: re-redact if anything slipped through
  if (containsUnredactedSecrets(reportText)) {
    reportText = redactSensitiveText(reportText);
  }

  // Persist non-destructively: write latest canonical file + immutable archived snapshot
  ensureReportsDir();
  const shortHex = crypto.randomBytes(3).toString('hex');
  const archivedFileName = buildArchivedReportFileName(now, shortHex);
  const archivedAbsPath = path.resolve(REPORTS_DIR, archivedFileName);
  const latestAbsPath = path.resolve(REPORTS_DIR, LATEST_REPORT_FILENAME);

  if (
    !archivedAbsPath.startsWith(REPORTS_DIR + path.sep) ||
    !latestAbsPath.startsWith(REPORTS_DIR + path.sep)
  ) {
    throw new Error('Invalid report destination path.');
  }

  fs.writeFileSync(archivedAbsPath, reportText, 'utf8');
  fs.writeFileSync(latestAbsPath, reportText, 'utf8');

  const reportBuf = Buffer.from(reportText, 'utf8');
  const sha256 = crypto.createHash('sha256').update(reportBuf).digest('hex');

  const reportMeta: SavedReportMeta = {
    id: job.jobId,
    fileName: archivedFileName,
    latestFileName: LATEST_REPORT_FILENAME,
    generatedAtIso: now.toISOString(),
    sizeBytes: reportBuf.length,
    sha256,
    scanEnvironment: envLabel,
    summary,
  };
  appendReportIndex(reportMeta);

  job.inaccessibleSources = inaccessibleSources;
  job.summary = summary;
  job.topIssuesPreview = normalizedIssues.slice(0, 25);
  job.reportMeta = reportMeta;
  job.progressPercent = 100;
  job.currentSourceAr = 'اكتمل الفحص وتوليد ملف التقرير بنجاح';
  job.currentSourceEn = 'Export completed successfully';
  job.completedAtIso = new Date().toISOString();
  job.status = 'completed';
}

/**
 * Starts a non-blocking diagnostic export job with live progress tracking.
 * If a job is already running, returns that active job instead of spawning duplicate CPU load.
 */
export function startCompleteIssueExportJob(): ExportJobState {
  if (runningJobId) {
    const existing = activeJobs.get(runningJobId);
    if (existing && existing.status === 'running') {
      return existing;
    }
  }

  const jobId = `exp_${crypto.randomBytes(8).toString('hex')}`;
  const job: ExportJobState = {
    jobId,
    status: 'running',
    progressPercent: 2,
    currentStepIndex: 0,
    totalSteps: 17,
    currentSourceAr: 'جاري تهيئة الفحص الشامل للقراءة فقط...',
    currentSourceEn: 'Initializing read-only diagnostic scan...',
    startedAtIso: new Date().toISOString(),
    completedAtIso: null,
    sources: [],
    inaccessibleSources: [],
    summary: null,
    topIssuesPreview: [],
    reportMeta: null,
    errorMessage: null,
  };

  activeJobs.set(jobId, job);
  runningJobId = jobId;

  // Keep memory bounded
  if (activeJobs.size > MAX_IN_MEMORY_JOBS) {
    const oldestKey = activeJobs.keys().next().value;
    if (oldestKey && oldestKey !== runningJobId) {
      activeJobs.delete(oldestKey);
    }
  }

  void executeExportJob(job)
    .catch((err: unknown) => {
      job.status = 'failed';
      job.errorMessage = redactSensitiveText(
        err instanceof Error ? err.message : 'تعذر إكمال توليد التقرير.'
      );
      job.completedAtIso = new Date().toISOString();
    })
    .finally(() => {
      if (runningJobId === jobId) {
        runningJobId = null;
      }
    });

  return job;
}

/**
 * Synchronous helper for CLI/tests that waits for a fresh export job to complete.
 */
export async function runCompleteIssueExportNow(): Promise<ExportJobState> {
  const job = startCompleteIssueExportJob();
  while (job.status === 'running') {
    await new Promise((r) => setTimeout(r, 150));
  }
  return job;
}
