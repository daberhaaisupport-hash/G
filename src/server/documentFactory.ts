/**
 * DABERHA AI 5.0 – Real Binary Document Factory & ZIP Packager
 * Generates verified non-empty binary files for DOCX, PDF, XLSX, PPTX, CSV, TXT, and ZIP.
 */

import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import JSZip from 'jszip';
import PDFDocument from 'pdfkit';
import PptxGenJS from 'pptxgenjs';
import { safeFilenameSlug } from '../utils/projectMasterLogic.ts';
import { escapeCsvCell } from '../utils/subscriptionLogic.ts';

export type DocumentOutputFormat = 'docx' | 'pdf' | 'xlsx' | 'pptx' | 'csv' | 'txt';

export interface StructuredDocumentPayload {
  title: string;
  subtitle?: string;
  author?: string;
  language?: 'ar' | 'en';
  sections: Array<{
    heading: string;
    paragraphs: string[];
    bullets?: string[];
  }>;
  table?: {
    title?: string;
    headers: string[];
    rows: string[][];
  };
  slides?: Array<{
    title: string;
    bullets: string[];
    notes?: string;
  }>;
}

export interface GeneratedBinaryFile {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  format: DocumentOutputFormat | 'zip';
  sizeBytes: number;
}

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function isRtlPayload(doc: StructuredDocumentPayload): boolean {
  if (doc.language === 'ar') return true;
  if (doc.language === 'en') return false;
  return containsArabic(doc.title) || doc.sections.some((s) => containsArabic(s.heading));
}

export async function generateDocxBuffer(doc: StructuredDocumentPayload): Promise<GeneratedBinaryFile> {
  const rtl = isRtlPayload(doc);
  const alignment = rtl ? AlignmentType.RIGHT : AlignmentType.LEFT;

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment,
      bidirectional: rtl,
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: '◆  DABERHA AI  ·  منصة دبّرها للذكاء الاصطناعي',
          bold: true,
          color: '0891B2',
          size: 18,
          rightToLeft: rtl,
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment,
      bidirectional: rtl,
      spacing: { after: 180 },
      children: [new TextRun({ text: doc.title, bold: true, size: 36, color: '0F172A', rightToLeft: rtl })],
    }),
  ];

  if (doc.subtitle) {
    children.push(
      new Paragraph({
        alignment,
        bidirectional: rtl,
        spacing: { after: 240 },
        children: [new TextRun({ text: doc.subtitle, italics: true, color: '475569', size: 22, rightToLeft: rtl })],
      })
    );
  }

  for (const section of doc.sections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment,
        bidirectional: rtl,
        spacing: { before: 240, after: 120 },
        children: [new TextRun({ text: section.heading, bold: true, size: 28, color: '0E7490', rightToLeft: rtl })],
      })
    );

    for (const para of section.paragraphs) {
      if (!para.trim()) continue;
      children.push(
        new Paragraph({
          alignment,
          bidirectional: rtl,
          spacing: { after: 120 },
          children: [new TextRun({ text: para.trim(), size: 22, rightToLeft: rtl })],
        })
      );
    }

    for (const bullet of section.bullets || []) {
      if (!bullet.trim()) continue;
      children.push(
        new Paragraph({
          alignment,
          bidirectional: rtl,
          spacing: { after: 80 },
          children: [new TextRun({ text: `• ${bullet.trim()}`, size: 22, rightToLeft: rtl })],
        })
      );
    }
  }

  if (doc.table && doc.table.headers.length > 0) {
    if (doc.table.title) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          alignment,
          bidirectional: rtl,
          spacing: { before: 240, after: 120 },
          children: [new TextRun({ text: doc.table.title, bold: true, size: 24, rightToLeft: rtl })],
        })
      );
    }

    const headerRow = new TableRow({
      tableHeader: true,
      children: doc.table.headers.map(
        (h) =>
          new TableCell({
            shading: { fill: '0F172A' },
            children: [
              new Paragraph({
                alignment,
                bidirectional: rtl,
                children: [new TextRun({ text: String(h), bold: true, color: 'FFFFFF', size: 20, rightToLeft: rtl })],
              }),
            ],
          })
      ),
    });

    const dataRows = (doc.table.rows || []).map(
      (row) =>
        new TableRow({
          children: doc.table!.headers.map(
            (_, idx) =>
              new TableCell({
                children: [
                  new Paragraph({
                    alignment,
                    bidirectional: rtl,
                    children: [new TextRun({ text: String(row[idx] ?? ''), size: 20, rightToLeft: rtl })],
                  }),
                ],
              })
          ),
        })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...dataRows],
      })
    );
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 360 },
      children: [
        new TextRun({
          text: `تم إنشاء هذا المستند بواسطة DABERHA AI · ${new Date().toISOString().slice(0, 10)}`,
          color: '64748B',
          size: 18,
          rightToLeft: rtl,
        }),
      ],
    })
  );

  const document = new Document({
    creator: doc.author || 'DABERHA AI',
    title: doc.title,
    description: 'Generated by DABERHA AI Document Factory',
    sections: [{ children }],
  });

  const buffer = await Packer.toBuffer(document);
  if (!buffer || buffer.length < 100) {
    throw new Error('فشل توليد ملف DOCX صالح.');
  }

  return {
    buffer,
    fileName: `${safeFilenameSlug(doc.title, 'daberha-document')}.docx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    format: 'docx',
    sizeBytes: buffer.length,
  };
}

export async function generatePdfBuffer(doc: StructuredDocumentPayload): Promise<GeneratedBinaryFile> {
  const rtl = isRtlPayload(doc);
  const regularFontPath = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
  const boldFontPath = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const hasUnicodeFont = fs.existsSync(regularFontPath);
  const hasBoldUnicodeFont = fs.existsSync(boldFontPath);

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: doc.title,
        Author: doc.author || 'DABERHA AI',
        Creator: 'DABERHA AI Document Factory',
      },
    });

    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    if (hasUnicodeFont) {
      pdf.registerFont('BodyFont', regularFontPath);
      pdf.registerFont('HeadingFont', hasBoldUnicodeFont ? boldFontPath : regularFontPath);
    }

    const setHeadingFont = (size: number) => {
      pdf.font(hasUnicodeFont ? 'HeadingFont' : 'Helvetica-Bold').fontSize(size);
    };
    const setBodyFont = (size: number) => {
      pdf.font(hasUnicodeFont ? 'BodyFont' : 'Helvetica').fontSize(size);
    };

    const align = rtl ? 'right' : 'left';

    // Top dual-tone brand bar (DABERHA AI Cyan -> Violet identity)
    pdf.save();
    pdf.rect(0, 0, pdf.page.width * 0.65, 10).fill('#06B6D4');
    pdf.rect(pdf.page.width * 0.65, 0, pdf.page.width * 0.35, 10).fill('#7C3AED');
    // Minimal geometric neural prism emblem matching DABERHA AI logo
    const badgeX = rtl ? pdf.page.width - 66 : 48;
    pdf.roundedRect(badgeX, 24, 18, 18, 4).fill('#0F172A');
    pdf.polygon([badgeX + 9, 27], [badgeX + 14, 33], [badgeX + 9, 39], [badgeX + 4, 33]).fill('#38BDF8');
    pdf.restore();

    pdf.y = 27;
    setHeadingFont(9.5);
    pdf.fillColor('#0E7490').text('DABERHA AI  ·  OFFICIAL DOCUMENT', rtl ? 48 : 74, 28, {
      width: pdf.page.width - 122,
      align,
    });
    pdf.moveDown(0.9);

    setHeadingFont(20);
    pdf.fillColor('#0F172A').text(doc.title, 48, pdf.y, { width: pdf.page.width - 96, align });
    if (doc.subtitle) {
      pdf.moveDown(0.35);
      setBodyFont(11);
      pdf.fillColor('#475569').text(doc.subtitle, { align });
    }
    pdf.moveDown(0.7);
    pdf.moveTo(48, pdf.y).lineTo(pdf.page.width - 48, pdf.y).strokeColor('#CBD5E1').stroke();
    pdf.moveDown(0.8);

    for (const section of doc.sections) {
      setHeadingFont(14);
      pdf.fillColor('#0E7490').text(section.heading, { align });
      pdf.moveDown(0.35);
      setBodyFont(10.5);
      pdf.fillColor('#1E293B');

      for (const para of section.paragraphs) {
        if (!para.trim()) continue;
        pdf.text(para.trim(), { align, lineGap: 3 });
        pdf.moveDown(0.4);
      }

      for (const bullet of section.bullets || []) {
        if (!bullet.trim()) continue;
        pdf.text(`• ${bullet.trim()}`, { align, indent: rtl ? 0 : 10, lineGap: 2 });
        pdf.moveDown(0.2);
      }
      pdf.moveDown(0.5);
    }

    if (doc.table && doc.table.headers.length > 0) {
      if (doc.table.title) {
        setHeadingFont(13);
        pdf.fillColor('#0E7490').text(doc.table.title, { align });
        pdf.moveDown(0.4);
      }
      setHeadingFont(9.5);
      pdf.fillColor('#0F172A').text(doc.table.headers.join('  |  '), { align });
      pdf.moveDown(0.25);
      setBodyFont(9.5);
      pdf.fillColor('#334155');
      for (const row of doc.table.rows || []) {
        pdf.text(row.map((c) => String(c ?? '')).join('  |  '), { align, lineGap: 2 });
        pdf.moveDown(0.2);
      }
    }

    pdf.moveDown(1);
    setBodyFont(8.5);
    pdf.fillColor('#64748B').text(`Generated by DABERHA AI · daberha-ai.ai.studio · ${new Date().toISOString().slice(0, 10)}`, {
      align: 'center',
    });

    pdf.end();
  });

  if (!buffer || buffer.length < 100) {
    throw new Error('فشل توليد ملف PDF صالح.');
  }

  return {
    buffer,
    fileName: `${safeFilenameSlug(doc.title, 'daberha-document')}.pdf`,
    mimeType: 'application/pdf',
    format: 'pdf',
    sizeBytes: buffer.length,
  };
}

export async function generateXlsxBuffer(doc: StructuredDocumentPayload): Promise<GeneratedBinaryFile> {
  const rtl = isRtlPayload(doc);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = doc.author || 'DABERHA AI';
  workbook.company = 'DABERHA AI';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('البيانات الرئيسية', {
    views: [{ rightToLeft: rtl }],
  });

  const headers =
    doc.table && doc.table.headers.length > 0
      ? doc.table.headers
      : ['القسم', 'العنوان', 'التفاصيل'];

  const rows =
    doc.table && doc.table.rows.length > 0
      ? doc.table.rows
      : doc.sections.flatMap((s, idx) => {
          const content = [...s.paragraphs, ...(s.bullets || []).map((b) => `• ${b}`)].join('\n');
          return [[String(idx + 1), s.heading, content]];
        });

  sheet.addRow(['DABERHA AI · التقرير والجداول المنظمة']);
  sheet.getRow(1).font = { bold: true, size: 10, color: { argb: 'FF0891B2' } };
  sheet.addRow([doc.title]);
  sheet.getRow(2).font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
  if (doc.subtitle) {
    sheet.addRow([doc.subtitle]);
    sheet.getRow(3).font = { italic: true, size: 10, color: { argb: 'FF475569' } };
  }
  sheet.addRow([]);

  const headerRow = sheet.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: rtl ? 'right' : 'left', vertical: 'middle', wrapText: true };
  });

  for (const row of rows) {
    const added = sheet.addRow(row.map((v) => String(v ?? '')));
    added.eachCell((cell) => {
      cell.alignment = { horizontal: rtl ? 'right' : 'left', vertical: 'top', wrapText: true };
    });
  }

  sheet.columns.forEach((col) => {
    col.width = 28;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (!buffer || buffer.length < 100) {
    throw new Error('فشل توليد ملف Excel XLSX صالح.');
  }

  return {
    buffer,
    fileName: `${safeFilenameSlug(doc.title, 'daberha-sheet')}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    format: 'xlsx',
    sizeBytes: buffer.length,
  };
}

export async function generatePptxBuffer(doc: StructuredDocumentPayload): Promise<GeneratedBinaryFile> {
  const rtl = isRtlPayload(doc);
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = doc.author || 'DABERHA AI';
  pptx.company = 'DABERHA AI';
  pptx.title = doc.title;
  pptx.rtlMode = rtl;

  // Slide 1: Dark Premium Branded Title Slide
  const cover = pptx.addSlide();
  cover.background = { color: '0A0F1E' };
  cover.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: '65%', h: 0.16, fill: { color: '06B6D4' } });
  cover.addShape(pptx.ShapeType.rect, { x: '65%', y: 0, w: '35%', h: 0.16, fill: { color: '7C3AED' } });
  cover.addShape(pptx.ShapeType.diamond, {
    x: rtl ? 12.1 : 0.8,
    y: 0.65,
    w: 0.36,
    h: 0.36,
    fill: { color: '38BDF8' },
  });
  cover.addText('DABERHA AI', {
    x: rtl ? 8.8 : 1.28,
    y: 0.64,
    w: 3.1,
    h: 0.38,
    fontSize: 13,
    bold: true,
    color: '38BDF8',
    align: rtl ? 'right' : 'left',
  });
  cover.addText(doc.title, {
    x: 0.8,
    y: 2.0,
    w: 11.7,
    h: 1.4,
    fontSize: 34,
    bold: true,
    color: 'FFFFFF',
    align: rtl ? 'right' : 'left',
  });
  if (doc.subtitle) {
    cover.addText(doc.subtitle, {
      x: 0.8,
      y: 3.5,
      w: 11.7,
      h: 1.0,
      fontSize: 18,
      color: '94A3B8',
      align: rtl ? 'right' : 'left',
    });
  }
  cover.addText(`DABERHA AI · PRESENTATION · ${new Date().toISOString().slice(0, 10)}`, {
    x: 0.8,
    y: 6.6,
    w: 11.7,
    h: 0.4,
    fontSize: 11,
    color: '22D3EE',
    align: rtl ? 'right' : 'left',
  });

  const slideDefs =
    doc.slides && doc.slides.length > 0
      ? doc.slides
      : doc.sections.map((s) => ({
          title: s.heading,
          bullets: [...s.paragraphs, ...(s.bullets || [])].filter(Boolean).slice(0, 6),
        }));

  for (const s of slideDefs.slice(0, 15)) {
    const slide = pptx.addSlide();
    slide.background = { color: '0F172A' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: '65%', h: 0.12, fill: { color: '06B6D4' } });
    slide.addShape(pptx.ShapeType.rect, { x: '65%', y: 0, w: '35%', h: 0.12, fill: { color: '8B5CF6' } });
    slide.addText(s.title, {
      x: 0.7,
      y: 0.45,
      w: 11.9,
      h: 0.8,
      fontSize: 24,
      bold: true,
      color: '22D3EE',
      align: rtl ? 'right' : 'left',
    });

    const bodyText = s.bullets.map((b) => `• ${b}`).join('\n\n');
    slide.addText(bodyText || '—', {
      x: 0.7,
      y: 1.45,
      w: 11.9,
      h: 5.1,
      fontSize: 16,
      color: 'E2E8F0',
      valign: 'top',
      align: rtl ? 'right' : 'left',
    });
    slide.addText('DABERHA AI', {
      x: 0.7,
      y: 6.85,
      w: 11.9,
      h: 0.35,
      fontSize: 9.5,
      color: '64748B',
      align: rtl ? 'left' : 'right',
    });
  }

  const rawOutput = await pptx.write({ outputType: 'nodebuffer' });
  const buffer = Buffer.isBuffer(rawOutput) ? rawOutput : Buffer.from(rawOutput as Uint8Array);
  if (!buffer || buffer.length < 100) {
    throw new Error('فشل توليد عرض PowerPoint PPTX صالح.');
  }

  return {
    buffer,
    fileName: `${safeFilenameSlug(doc.title, 'daberha-presentation')}.pptx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    format: 'pptx',
    sizeBytes: buffer.length,
  };
}

export function generateCsvBuffer(doc: StructuredDocumentPayload): GeneratedBinaryFile {
  const headers =
    doc.table && doc.table.headers.length > 0 ? doc.table.headers : ['القسم', 'المحتوى'];
  const rows =
    doc.table && doc.table.rows.length > 0
      ? doc.table.rows
      : doc.sections.map((s) => [s.heading, [...s.paragraphs, ...(s.bullets || [])].join(' | ')]);

  const lines = [
    headers.map((h) => escapeCsvCell(h)).join(','),
    ...rows.map((r) => headers.map((_, idx) => escapeCsvCell(r[idx] ?? '')).join(',')),
  ];

  // UTF-8 BOM so Microsoft Excel displays Arabic cleanly without mojibake
  const buffer = Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf-8');
  return {
    buffer,
    fileName: `${safeFilenameSlug(doc.title, 'daberha-data')}.csv`,
    mimeType: 'text/csv; charset=utf-8',
    format: 'csv',
    sizeBytes: buffer.length,
  };
}

export function generateTxtBuffer(doc: StructuredDocumentPayload): GeneratedBinaryFile {
  const lines: string[] = [doc.title, '='.repeat(Math.min(60, Math.max(12, doc.title.length)))];
  if (doc.subtitle) lines.push(doc.subtitle);
  lines.push('');

  for (const s of doc.sections) {
    lines.push(`## ${s.heading}`);
    for (const p of s.paragraphs) lines.push(p);
    for (const b of s.bullets || []) lines.push(`- ${b}`);
    lines.push('');
  }

  if (doc.table && doc.table.headers.length > 0) {
    if (doc.table.title) lines.push(`### ${doc.table.title}`);
    lines.push(doc.table.headers.join(' | '));
    for (const r of doc.table.rows || []) {
      lines.push(r.join(' | '));
    }
    lines.push('');
  }

  lines.push('---');
  lines.push(`Generated by DABERHA AI · ${new Date().toISOString().slice(0, 10)}`);

  const buffer = Buffer.from(lines.join('\n'), 'utf-8');
  return {
    buffer,
    fileName: `${safeFilenameSlug(doc.title, 'daberha-text')}.txt`,
    mimeType: 'text/plain; charset=utf-8',
    format: 'txt',
    sizeBytes: buffer.length,
  };
}

export async function generateDocumentBinary(
  format: DocumentOutputFormat,
  doc: StructuredDocumentPayload
): Promise<GeneratedBinaryFile> {
  switch (format) {
    case 'docx':
      return generateDocxBuffer(doc);
    case 'pdf':
      return generatePdfBuffer(doc);
    case 'xlsx':
      return generateXlsxBuffer(doc);
    case 'pptx':
      return generatePptxBuffer(doc);
    case 'csv':
      return generateCsvBuffer(doc);
    case 'txt':
      return generateTxtBuffer(doc);
    default:
      throw new Error('صيغة الملف المطلوبة غير مدعومة.');
  }
}

/**
 * Packages multi-file Website or App Builder output into a real, verified .zip archive
 * while stripping path traversal segments (.. / leading slashes).
 */
export async function buildProjectZipBuffer(params: {
  projectName: string;
  files: Array<{ path: string; content: string }>;
}): Promise<GeneratedBinaryFile> {
  const zip = new JSZip();
  let addedCount = 0;

  for (const f of params.files) {
    if (!f || typeof f.path !== 'string' || typeof f.content !== 'string') continue;
    const safePath = f.path
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .split('/')
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .join('/');
    if (!safePath) continue;
    zip.file(safePath, f.content);
    addedCount += 1;
  }

  if (addedCount === 0) {
    throw new Error('لا توجد ملفات صالحة لضغطها في أرشيف ZIP.');
  }

  // Add a clean DABERHA AI attribution notice if no README exists
  if (!zip.file('DABERHA-AI-EXPORT.txt')) {
    zip.file(
      'DABERHA-AI-EXPORT.txt',
      `DABERHA AI · Project Export\nProject: ${params.projectName}\nGenerated: ${new Date().toISOString()}\nPlatform: https://daberha-ai.ai.studio\n`
    );
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  if (!buffer || buffer.length < 30) {
    throw new Error('فشل إنشاء ملف ZIP صالح.');
  }

  return {
    buffer,
    fileName: `${safeFilenameSlug(params.projectName, 'daberha-project')}.zip`,
    mimeType: 'application/zip',
    format: 'zip',
    sizeBytes: buffer.length,
  };
}
