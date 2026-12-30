/**
 * DABERHA AI 5.0 – File Intelligence Engine
 * Real server-side extraction for PDF, DOCX, XLSX, PPTX, CSV, TXT, and Images.
 */

import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export type SupportedIntelFileType = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'csv' | 'txt' | 'image';

export interface IncomingIntelFile {
  fileName: string;
  mimeType: string;
  base64Data: string;
}

export interface ParsedIntelFile {
  fileName: string;
  fileType: SupportedIntelFileType;
  mimeType: string;
  sizeBytes: number;
  extractedText: string;
  inlineImage?: { data: string; mimeType: string };
}

export function detectIntelFileType(fileName: string, mimeType: string): SupportedIntelFileType {
  const lowerName = fileName.toLowerCase();
  const lowerMime = mimeType.toLowerCase();
  if (lowerMime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lowerName)) return 'image';
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) return 'pdf';
  if (
    lowerMime.includes('wordprocessingml') ||
    lowerName.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (
    lowerMime.includes('spreadsheetml') ||
    lowerName.endsWith('.xlsx')
  ) {
    return 'xlsx';
  }
  if (
    lowerMime.includes('presentationml') ||
    lowerName.endsWith('.pptx')
  ) {
    return 'pptx';
  }
  if (lowerMime.includes('csv') || lowerName.endsWith('.csv')) return 'csv';
  return 'txt';
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function extractPptxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const numA = Number(/slide(\d+)\.xml/i.exec(a)?.[1] || 0);
      const numB = Number(/slide(\d+)\.xml/i.exec(b)?.[1] || 0);
      return numA - numB;
    });

  const slidesOut: string[] = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const xml = await zip.files[slidePaths[i]].async('string');
    const runs = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
      decodeXmlEntities(m[1]).trim()
    );
    const cleaned = runs.filter(Boolean).join(' ');
    if (cleaned) {
      slidesOut.push(`--- شريحة ${i + 1} ---\n${cleaned}`);
    }
  }
  return slidesOut.join('\n\n');
}

async function extractXlsxText(buffer: Buffer): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const parts: string[] = [];

  workbook.eachSheet((sheet) => {
    const rows: string[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > 200) return;
      const values = (row.values as unknown[]).slice(1).map((cell) => {
        if (cell === null || cell === undefined) return '';
        if (typeof cell === 'object' && 'text' in (cell as Record<string, unknown>)) {
          return String((cell as { text?: unknown }).text ?? '');
        }
        if (typeof cell === 'object' && 'result' in (cell as Record<string, unknown>)) {
          return String((cell as { result?: unknown }).result ?? '');
        }
        return String(cell);
      });
      if (values.some((v) => v.trim())) {
        rows.push(values.join(' | '));
      }
    });
    if (rows.length) {
      parts.push(`=== ورقة: ${sheet.name} ===\n${rows.join('\n')}`);
    }
  });

  return parts.join('\n\n');
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return typeof text === 'string' ? text.trim() : '';
}

export async function parseIntelFile(file: IncomingIntelFile): Promise<ParsedIntelFile> {
  const cleanBase64 = file.base64Data.includes(',')
    ? file.base64Data.slice(file.base64Data.indexOf(',') + 1)
    : file.base64Data;
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    throw new Error(`الملف "${file.fileName}" فارغ أو غير صالح.`);
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error(`حجم الملف "${file.fileName}" يتجاوز الحد المسموح (10MB).`);
  }

  const fileType = detectIntelFileType(file.fileName, file.mimeType);

  if (fileType === 'image') {
    return {
      fileName: file.fileName,
      fileType,
      mimeType: file.mimeType || 'image/png',
      sizeBytes: buffer.length,
      extractedText: `[صورة مرفقة: ${file.fileName}]`,
      inlineImage: { data: cleanBase64, mimeType: file.mimeType || 'image/png' },
    };
  }

  let extracted = '';
  try {
    if (fileType === 'pdf') {
      extracted = await extractPdfText(buffer);
    } else if (fileType === 'docx') {
      const result = await mammoth.extractRawText({ buffer });
      extracted = (result.value || '').trim();
    } else if (fileType === 'xlsx') {
      extracted = await extractXlsxText(buffer);
    } else if (fileType === 'pptx') {
      extracted = await extractPptxText(buffer);
    } else {
      extracted = buffer.toString('utf-8').trim();
    }
  } catch (err) {
    throw new Error(
      `تعذّر قراءة محتوى الملف "${file.fileName}" (${fileType.toUpperCase()}): ${
        err instanceof Error ? err.message : 'صيغة غير صالحة'
      }`
    );
  }

  return {
    fileName: file.fileName,
    fileType,
    mimeType: file.mimeType || 'application/octet-stream',
    sizeBytes: buffer.length,
    extractedText: extracted.slice(0, 40_000),
  };
}
