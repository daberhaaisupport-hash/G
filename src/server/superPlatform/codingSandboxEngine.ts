/**
 * DABERHA AI — Coding Agent & Isolated JS/Test Sandbox Engine
 * Executes pure JavaScript logic & unit tests safely inside an isolated Node `vm`
 * context with zero access to `process`, `require`, `fs`, network, or host env.
 * Provides AI-assisted code generation, bug fixing, security/code review, optimization,
 * test generation, and documentation generation.
 */

import vm from 'node:vm';
import { validateSandboxCodeSafety } from '../../utils/superPlatformLogic.ts';
import { executeFreeMultiEngineText } from '../freeEngineHub.ts';

export interface SandboxTestCaseResult {
  name: string;
  passed: boolean;
  error?: string;
}

export interface SandboxExecutionResult {
  ok: boolean;
  logs: string[];
  tests: SandboxTestCaseResult[];
  passedCount: number;
  failedCount: number;
  error: string | null;
  durationMs: number;
}

export interface SandboxProjectFile {
  path: string;
  content: string;
  language: string;
}

export interface CodingAgentAssistResult {
  action: 'generate' | 'fix' | 'review' | 'optimize' | 'tests' | 'docs';
  markdown: string;
  suggestedCode: string | null;
  engineUsed: string;
  modelUsed: string;
  durationMs: number;
}

function safeStringifyArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (typeof arg === 'number' || typeof arg === 'boolean' || arg === null || arg === undefined) {
    return String(arg);
  }
  try {
    return JSON.stringify(arg);
  } catch {
    return Object.prototype.toString.call(arg);
  }
}

export function runIsolatedJsSandbox(params: {
  code: string;
  testCode?: string;
  timeoutMs?: number;
}): SandboxExecutionResult {
  const started = Date.now();
  const mainCode = String(params.code || '');
  const testCode = String(params.testCode || '');

  const checkMain = validateSandboxCodeSafety(mainCode);
  if (!checkMain.safe) {
    return {
      ok: false,
      logs: [],
      tests: [],
      passedCount: 0,
      failedCount: 0,
      error: checkMain.reasonAr || 'تم رفض الكود لأسباب أمنية.',
      durationMs: Date.now() - started,
    };
  }

  if (testCode.trim()) {
    const checkTests = validateSandboxCodeSafety(testCode);
    if (!checkTests.safe) {
      return {
        ok: false,
        logs: [],
        tests: [],
        passedCount: 0,
        failedCount: 0,
        error: checkTests.reasonAr || 'تم رفض كود الاختبارات لأسباب أمنية.',
        durationMs: Date.now() - started,
      };
    }
  }

  const logs: string[] = [];
  const pushLog = (prefix: string, args: unknown[]) => {
    if (logs.length >= 120) return;
    const text = args.map(safeStringifyArg).join(' ').slice(0, 800);
    logs.push(prefix ? `${prefix} ${text}` : text);
  };

  const registeredTests: Array<{ name: string; fn: () => void }> = [];
  const assertObj = Object.freeze({
    ok(condition: unknown, msg?: string) {
      if (!condition) throw new Error(msg || 'Assertion failed: expected truthy value');
    },
    equal(actual: unknown, expected: unknown, msg?: string) {
      if (actual !== expected) {
        throw new Error(
          msg || `Expected ${safeStringifyArg(expected)}, got ${safeStringifyArg(actual)}`
        );
      }
    },
    deepEqual(actual: unknown, expected: unknown, msg?: string) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(
          msg ||
            `Deep equal failed. Expected ${safeStringifyArg(expected)}, got ${safeStringifyArg(actual)}`
        );
      }
    },
    throws(fn: () => void, msg?: string) {
      let threw = false;
      try {
        fn();
      } catch {
        threw = true;
      }
      if (!threw) {
        throw new Error(msg || 'Expected function to throw an error');
      }
    },
  });

  const sandboxGlobals = Object.create(null) as Record<string, unknown>;
  sandboxGlobals.console = Object.freeze({
    log: (...args: unknown[]) => pushLog('', args),
    info: (...args: unknown[]) => pushLog('[info]', args),
    warn: (...args: unknown[]) => pushLog('[warn]', args),
    error: (...args: unknown[]) => pushLog('[error]', args),
  });
  sandboxGlobals.assert = assertObj;
  sandboxGlobals.test = (name: string, fn: () => void) => {
    if (registeredTests.length < 50 && typeof fn === 'function') {
      registeredTests.push({ name: String(name || 'اختبار'), fn });
    }
  };
  sandboxGlobals.Math = Math;
  sandboxGlobals.JSON = JSON;
  sandboxGlobals.Date = Date;
  sandboxGlobals.Array = Array;
  sandboxGlobals.Object = Object;
  sandboxGlobals.String = String;
  sandboxGlobals.Number = Number;
  sandboxGlobals.Boolean = Boolean;
  sandboxGlobals.RegExp = RegExp;
  sandboxGlobals.Map = Map;
  sandboxGlobals.Set = Set;
  sandboxGlobals.Error = Error;
  sandboxGlobals.TypeError = TypeError;
  sandboxGlobals.RangeError = RangeError;
  sandboxGlobals.parseInt = parseInt;
  sandboxGlobals.parseFloat = parseFloat;
  sandboxGlobals.isNaN = isNaN;
  sandboxGlobals.isFinite = isFinite;

  const context = vm.createContext(sandboxGlobals, {
    codeGeneration: { strings: false, wasm: false },
  });

  const timeout = Math.min(2_000, Math.max(250, params.timeoutMs || 1_500));
  const combinedSource = `"use strict";\n${mainCode}\n;\n${testCode}`;

  try {
    const script = new vm.Script(combinedSource, { filename: 'daberha-sandbox.js' });
    script.runInContext(context, { timeout });
  } catch (err) {
    return {
      ok: false,
      logs,
      tests: [],
      passedCount: 0,
      failedCount: 0,
      error: err instanceof Error ? err.message : 'حدث خطأ أثناء تنفيذ الكود في الـ Sandbox.',
      durationMs: Date.now() - started,
    };
  }

  const testResults: SandboxTestCaseResult[] = [];
  for (const t of registeredTests) {
    try {
      t.fn();
      testResults.push({ name: t.name, passed: true });
    } catch (err) {
      testResults.push({
        name: t.name,
        passed: false,
        error: err instanceof Error ? err.message : 'فشل الاختبار',
      });
    }
  }

  const passedCount = testResults.filter((t) => t.passed).length;
  const failedCount = testResults.filter((t) => !t.passed).length;

  return {
    ok: failedCount === 0,
    logs,
    tests: testResults,
    passedCount,
    failedCount,
    error: failedCount > 0 ? `فشل ${failedCount} من أصل ${testResults.length} اختبارات.` : null,
    durationMs: Date.now() - started,
  };
}

function extractFirstCodeBlock(markdown: string): string | null {
  const m = /```(?:[a-zA-Z0-9_-]+)?\n([\s\S]*?)```/.exec(markdown);
  return m?.[1]?.trim() || null;
}

export async function runCodingAgentAction(params: {
  action: 'generate' | 'fix' | 'review' | 'optimize' | 'tests' | 'docs';
  prompt: string;
  files: SandboxProjectFile[];
  framework?: string;
  language?: 'ar' | 'en';
  signal?: AbortSignal;
}): Promise<CodingAgentAssistResult> {
  const started = Date.now();
  const langRule =
    params.language === 'en'
      ? 'Explain concisely in English.'
      : 'اشرح الخطوات والتعديلات باللغة العربية الاحترافية الواضحة.';

  const filesCorpus = params.files
    .slice(0, 6)
    .map((f) => `### File: ${f.path} (${f.language})\n\`\`\`${f.language}\n${f.content.slice(0, 6_000)}\n\`\`\``)
    .join('\n\n');

  const actionInstructions: Record<CodingAgentAssistResult['action'], string> = {
    generate:
      'أنشئ كوداً عملياً ونظيفاً ومكتملاً داخل بلوك ```javascript (أو html إذا طلب المشروع HTML) مع شرح مختصر.',
    fix: 'حدّد سبب الخطأ في الكود بدقة ثم قدّم الكود المُصلَح كاملاً داخل بلوك كود جاهز للتشغيل المباشر.',
    review:
      'أجرِ مراجعة برمجية وأمنية شاملة (Code & Security Review): اذكر الأخطاء، الثغرات، نقاط الضعف، وتحسينات البنية المعمارية.',
    optimize:
      'حسّن أداء الكود ونظافته وتعقيده الزمني (Time/Space Complexity) وقدّم النسخة المحسّنة كاملة داخل بلوك كود.',
    tests:
      'اكتب اختبارات وحدة حقيقية متوافقة مع دالتي test(name, fn) و assert.equal / assert.deepEqual / assert.ok / assert.throws داخل بلوك ```javascript بحيث تعمل مباشرة في DABERHA Sandbox بدون import خارجي.',
    docs: 'اكتب توثيقاً احترافياً بصيغة Markdown (README / API Docs) يشمل نظرة عامة، الدوال، أمثلة الاستخدام، وملاحظات الصيانة.',
  };

  const res = await executeFreeMultiEngineText({
    prompt: `إطار المشروع: ${params.framework || 'javascript'}
الإجراء المطلوب: ${params.action}
طلب المستخدم: ${params.prompt}

ملفات المشروع الحالية:
${filesCorpus || '(مشروع جديد فارغ)'}`,
    systemInstruction: `أنت وكيل البرمجة المتخصص (Coding Agent) في DABERHA AI.
${actionInstructions[params.action]}
${langRule}
لا تستخدم أي مكتبات نظامية خطيرة (fs/child_process/process) في كود الـ Sandbox.`,
    mode: 'pro',
    toolSlug: `coding-agent-${params.action}`,
    timeoutMs: 32_000,
    signal: params.signal,
  });

  return {
    action: params.action,
    markdown: res.text,
    suggestedCode: extractFirstCodeBlock(res.text),
    engineUsed: res.engineUsed,
    modelUsed: res.actualModelId,
    durationMs: Date.now() - started,
  };
}
