import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  buildSafePdfDownloadFilename,
  computeEffectiveCertificateStatus,
  MAX_CERTIFICATE_PDF_BYTES,
  resolveSafeCertificatePath,
  SEEDED_RAIUC_ASSET_RELATIVE_PATH,
  SEEDED_RAIUC_CERTIFICATE,
  validateUploadedPdfBuffer,
  validateVerificationUrl,
} from './certificationsLogic';

test('Seeded RAIUC certificate metadata matches official document strictly without ISO claims', () => {
  assert.equal(SEEDED_RAIUC_CERTIFICATE.organizationName, 'DABERHA AI');
  assert.equal(SEEDED_RAIUC_CERTIFICATE.departmentName, 'AI and Automation Department');
  assert.equal(SEEDED_RAIUC_CERTIFICATE.certificateName, 'Responsible AI Use Certificate');
  assert.equal(
    SEEDED_RAIUC_CERTIFICATE.issuingOrganization,
    'Responsible AI Use Campaign (RAIUC)'
  );
  assert.equal(SEEDED_RAIUC_CERTIFICATE.certificateNumber, 'RAIUC-2026-693Z6X4E1U');
  assert.equal(SEEDED_RAIUC_CERTIFICATE.issueDate, '2026-12-18');
  assert.equal(SEEDED_RAIUC_CERTIFICATE.expiryDate, '2027-12-18');
  assert.equal(
    SEEDED_RAIUC_CERTIFICATE.verificationUrl,
    'https://www.raiuc.org/certificate/RAIUC-2026-693Z6X4E1U'
  );
  assert.match(SEEDED_RAIUC_CERTIFICATE.disclaimerAr, /ليست شهادة ISO/);
  assert.match(SEEDED_RAIUC_CERTIFICATE.disclaimerEn, /not an ISO certification/i);
});

test('Automatic expiry rule never reports a certificate as valid after its expiryDate', () => {
  // Before expiry (18 Dec 2026 -> valid until 18 Dec 2027)
  const validNow = computeEffectiveCertificateStatus({
    storedStatus: 'valid',
    expiryDate: '2027-12-18',
    now: new Date('2026-12-18T12:00:00Z'),
  });
  assert.equal(validNow.effectiveStatus, 'valid');
  assert.equal(validNow.isExpired, false);
  assert.ok((validNow.daysRemaining ?? 0) >= 365);

  // On exact expiry day (still valid until 23:59:59.999 UTC)
  const onExpiryDay = computeEffectiveCertificateStatus({
    storedStatus: 'valid',
    expiryDate: '2027-12-18',
    now: new Date('2027-12-18T18:00:00Z'),
  });
  assert.equal(onExpiryDay.effectiveStatus, 'valid');
  assert.equal(onExpiryDay.isExpired, false);

  // One day AFTER expiry -> MUST automatically switch to 'expired' even if DB still says 'valid'
  const afterExpiry = computeEffectiveCertificateStatus({
    storedStatus: 'valid',
    expiryDate: '2027-12-18',
    now: new Date('2027-12-19T00:00:01Z'),
  });
  assert.equal(afterExpiry.effectiveStatus, 'expired');
  assert.equal(afterExpiry.isExpired, true);

  // Revoked always stays revoked
  const revoked = computeEffectiveCertificateStatus({
    storedStatus: 'revoked',
    expiryDate: '2027-12-18',
    now: new Date('2026-12-18T12:00:00Z'),
  });
  assert.equal(revoked.effectiveStatus, 'revoked');
});

test('PDF validator accepts the real attached RAIUC PDF untouched and verifies SHA-256', () => {
  const realPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio',
    SEEDED_RAIUC_ASSET_RELATIVE_PATH
  );
  const rawBuffer = fs.readFileSync(realPath);
  const result = validateUploadedPdfBuffer({
    buffer: rawBuffer,
    filename: 'RAIUC_Certificate_-_RAIUC-2026-693Z6X4E1U.pdf',
    mimeType: 'application/pdf',
  });
  assert.equal(result.valid, true);
  assert.equal(result.sizeBytes, rawBuffer.length);
  assert.equal(
    result.sha256,
    'b053984b92bad6cbf3e6d945f9cedfac1b8899f4a045c7587c13ab2ab983b0c9'
  );
});

test('PDF validator rejects spoofed HTML/JS files, wrong MIME, empty buffers, and oversized files', () => {
  const spoofedHtml = Buffer.from(
    '<html><body><script>alert(1)</script>' + 'A'.repeat(200) + '</body></html>',
    'utf-8'
  );
  assert.equal(
    validateUploadedPdfBuffer({
      buffer: spoofedHtml,
      filename: 'malicious.pdf',
      mimeType: 'application/pdf',
    }).valid,
    false
  );

  const missingEof = Buffer.from('%PDF-1.7\n' + '0'.repeat(200), 'ascii');
  assert.equal(
    validateUploadedPdfBuffer({
      buffer: missingEof,
      filename: 'truncated.pdf',
      mimeType: 'application/pdf',
    }).valid,
    false
  );

  const validMinimal = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n' + ' '.repeat(120) + '\n%%EOF\n',
    'ascii'
  );
  assert.equal(
    validateUploadedPdfBuffer({
      buffer: validMinimal,
      filename: 'script.html',
      mimeType: 'application/pdf',
    }).valid,
    false
  );
  assert.equal(
    validateUploadedPdfBuffer({
      buffer: validMinimal,
      filename: 'cert.pdf',
      mimeType: 'text/html',
    }).valid,
    false
  );
  assert.equal(
    validateUploadedPdfBuffer({
      buffer: validMinimal,
      filename: 'cert.pdf',
      mimeType: 'application/pdf',
    }).valid,
    true
  );

  const oversized = Buffer.alloc(MAX_CERTIFICATE_PDF_BYTES + 10, 0x20);
  oversized.write('%PDF-1.7\n', 0, 'ascii');
  oversized.write('\n%%EOF', oversized.length - 6, 'ascii');
  assert.equal(
    validateUploadedPdfBuffer({
      buffer: oversized,
      filename: 'huge.pdf',
      mimeType: 'application/pdf',
    }).valid,
    false
  );
});

test('Verification URL validator permits official HTTPS URLs and blocks unsafe schemes or local hosts', () => {
  assert.equal(
    validateVerificationUrl('https://www.raiuc.org/certificate/RAIUC-2026-693Z6X4E1U').valid,
    true
  );
  assert.equal(validateVerificationUrl('javascript:alert(1)').valid, false);
  assert.equal(validateVerificationUrl('data:text/html,<script>1</script>').valid, false);
  assert.equal(validateVerificationUrl('http://www.raiuc.org/cert').valid, false);
  assert.equal(validateVerificationUrl('https://localhost/admin').valid, false);
  assert.equal(validateVerificationUrl('https://127.0.0.1/secret').valid, false);
  assert.equal(validateVerificationUrl('https://169.254.169.254/latest/meta-data').valid, false);
});

test('Path confinement and filename sanitizer prevent traversal and header injection', () => {
  const baseDir = '/app/applet/public/assets/aistudio';
  assert.equal(resolveSafeCertificatePath(baseDir, '../../.env'), null);
  assert.equal(resolveSafeCertificatePath(baseDir, '/etc/passwd'), null);
  assert.equal(resolveSafeCertificatePath(baseDir, 'cert\0.pdf'), null);
  assert.ok(
    resolveSafeCertificatePath(baseDir, SEEDED_RAIUC_ASSET_RELATIVE_PATH)?.startsWith(baseDir + '/')
  );

  const safeName = buildSafePdfDownloadFilename(
    '../../evil"\r\nContent-Type: text/html.pdf',
    'RAIUC-2026-693Z6X4E1U'
  );
  assert.ok(!safeName.includes('..'));
  assert.ok(!safeName.includes('/'));
  assert.ok(!safeName.includes('\r'));
  assert.ok(!safeName.includes('"'));
  assert.ok(safeName.endsWith('.pdf'));
});
