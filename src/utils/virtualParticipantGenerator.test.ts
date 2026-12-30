import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateVirtualParticipantsBatch } from './virtualParticipantGenerator.ts';

describe('CSPRNG 1000 Virtual Participants Generator', () => {
  it('generates exactly 1000 diverse participants with 100% unique emails, keys, and entry codes', () => {
    const batch = generateVirtualParticipantsBatch({
      count: 1000,
      startSequenceNumber: 1,
    });

    assert.equal(batch.length, 1000);

    const emails = new Set<string>();
    const keys = new Set<string>();
    const codes = new Set<string>();
    const names = new Set<string>();

    for (const p of batch) {
      assert.ok(p.displayName.trim().length >= 3);
      assert.match(p.email, /^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/);
      assert.match(p.participantKey, /^vp_[0-9a-f-]{36}$/);
      assert.match(p.entryCode, /^DBG26-\d{4,}-[A-F0-9]{4,}$/);
      emails.add(p.email);
      keys.add(p.participantKey);
      codes.add(p.entryCode);
      names.add(p.displayName);
    }

    assert.equal(emails.size, 1000, 'All 1000 emails must be strictly unique');
    assert.equal(keys.size, 1000, 'All 1000 independent participant IDs must be strictly unique');
    assert.equal(codes.size, 1000, 'All 1000 entry codes must be strictly unique');
    assert.ok(names.size >= 700, `Expected high name diversity (>=700 unique), got ${names.size}`);
  });

  it('respects existingEmails and existingEntryCodes to avoid collisions on top-up runs', () => {
    const first = generateVirtualParticipantsBatch({ count: 50, startSequenceNumber: 1 });
    const existingEmails = new Set(first.map((p) => p.email));
    const existingCodes = new Set(first.map((p) => p.entryCode));

    const second = generateVirtualParticipantsBatch({
      count: 50,
      startSequenceNumber: 51,
      existingEmails,
      existingEntryCodes: existingCodes,
    });

    for (const p of second) {
      assert.equal(existingEmails.has(p.email), false);
      assert.equal(existingCodes.has(p.entryCode), false);
    }
  });

  it('strictly never uses Math.random anywhere in generator source', () => {
    const rawSrc = fs.readFileSync(new URL('./virtualParticipantGenerator.ts', import.meta.url), 'utf8');
    const codeOnly = rawSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
    assert.equal(/\bMath\.random\b/.test(codeOnly), false);
  });
});
