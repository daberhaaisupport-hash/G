export type PmTabId =
  | 'hub'
  | 'website'
  | 'app'
  | 'brand'
  | 'business'
  | 'content'
  | 'documents'
  | 'code'
  | 'agents'
  | 'tasks'
  | 'files'
  | 'research'
  | 'models'
  | 'memory';

export type ProviderChoice = 'auto' | 'gemini' | 'groq' | 'openrouter';
export type SpeedModeChoice = 'auto' | 'fast' | 'quality';

export interface PmProjectRecord {
  id: number;
  userId: number;
  title: string;
  description: string;
  projectType: string;
  status: string;
  isSaved: boolean;
  language: string;
  ideaPlanJson: string | null;
  artifactsJson: string | null;
  decisionsJson: string | null;
  techStackJson: string | null;
  progressPercent: number;
  createdAt: string;
  updatedAt: string;
}

export interface PmTaskRecord {
  id: number;
  projectId: number;
  phase: string;
  title: string;
  description: string;
  agentKey: string;
  stepOrder: number;
  status: 'pending' | 'running' | 'paused' | 'completed' | 'failed' | string;
  outputContent: string | null;
  errorMessage: string | null;
  editLogJson: string | null;
  modelUsed: string | null;
  durationMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface PmMemoryRecord {
  id: number;
  projectId: number;
  entryType: string;
  title: string;
  content: string;
  createdAt: string;
}

export interface PmFileRecord {
  id: number;
  fileName: string;
  fileType: string;
  mimeType: string;
  sizeBytes: number;
  summaryText: string | null;
  createdAt: string;
}

export interface PmSharedProps {
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  activeProject: PmProjectRecord | null;
  provider: ProviderChoice;
  selectedModel: string;
  speedMode: SpeedModeChoice;
  uiDir: 'rtl' | 'ltr';
  onOpenAuthModal: () => void;
  onRefreshActiveProject: () => Promise<void>;
  onSwitchTab: (tab: PmTabId, starterPrompt?: string) => void;
  starterPrompt?: string;
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function downloadZipFromApi(
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>,
  projectName: string,
  files: Array<{ path: string; content: string }>
): Promise<void> {
  const res = await apiFetch('/api/pm/export-zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectName, files }),
  });
  if (!res.ok) {
    let msg = 'تعذّر تصدير ملف ZIP.';
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData?.error) msg = errData.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = /filename="([^"]+)"/.exec(disposition);
  triggerBlobDownload(blob, match?.[1] || 'daberha-project.zip');
}
