import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  buildGiftCardsCsv,
  convertLocalAmountToUsdCents,
  convertUsdCentsToDisplay,
  detectCountryAndCurrencyFromHeaders,
  escapeCsvCell,
  formatWalletMoney,
  generateDepositReferenceCode,
  generateGiftCardCode,
  generateLedgerTxReference,
  isValidGiftCardCodeFormat,
  normalizeGiftCardCode,
  normalizeWalletTikTokConfig,
  resolveCurrencyForCountry,
  validateProofImageDataUrl,
  verifyLedgerEntryInvariant,
} from './walletLogic';

test('country-to-currency detection covers all requested regional and global markets', () => {
  assert.equal(resolveCurrencyForCountry('IQ'), 'IQD');
  assert.equal(resolveCurrencyForCountry('US'), 'USD');
  assert.equal(resolveCurrencyForCountry('SA'), 'SAR');
  assert.equal(resolveCurrencyForCountry('AE'), 'AED');
  assert.equal(resolveCurrencyForCountry('KW'), 'KWD');
  assert.equal(resolveCurrencyForCountry('EG'), 'EGP');
  assert.equal(resolveCurrencyForCountry('GB'), 'GBP');
  assert.equal(resolveCurrencyForCountry('JO'), 'JOD');
  assert.equal(resolveCurrencyForCountry('TR'), 'TRY');
  assert.equal(resolveCurrencyForCountry('XX'), 'USD');

  const iqGeo = detectCountryAndCurrencyFromHeaders({ 'cf-ipcountry': 'IQ' });
  assert.equal(iqGeo.countryCode, 'IQ');
  assert.equal(iqGeo.currencyCode, 'IQD');
  assert.equal(iqGeo.detectionSource, 'geo_header');

  const saLang = detectCountryAndCurrencyFromHeaders({ 'accept-language': 'ar-SA,ar;q=0.9' });
  assert.equal(saLang.countryCode, 'SA');
  assert.equal(saLang.currencyCode, 'SAR');
  assert.equal(saLang.detectionSource, 'accept_language');
});

test('base USD cents balance never changes when converting across display currencies', () => {
  const baseCents = 1000; // $10.00 canonical base balance
  const inIqd = convertUsdCentsToDisplay(baseCents, 1310, 0);
  const inSar = convertUsdCentsToDisplay(baseCents, 3.75, 2);
  const inKwd = convertUsdCentsToDisplay(baseCents, 0.307, 3);
  assert.equal(inIqd, 13100);
  assert.equal(inSar, 37.5);
  assert.equal(inKwd, 3.07);
  // Base balance remains strictly intact
  assert.equal(baseCents, 1000);

  // Round-trip IQD 5,000 -> USD cents -> exact positive integer
  const iqd5000Cents = convertLocalAmountToUsdCents(5000, 1310);
  assert.equal(iqd5000Cents, 382); // $3.82
  assert.equal(convertLocalAmountToUsdCents(-50, 1310), 0);
  assert.equal(convertLocalAmountToUsdCents(0, 1310), 0);

  assert.equal(
    formatWalletMoney({ usdCents: 1000, currencyCode: 'USD', ratePerUsd: 1 }),
    '$10.00'
  );
  assert.equal(
    formatWalletMoney({ usdCents: 1000, currencyCode: 'IQD', ratePerUsd: 1310, decimals: 0, isArabic: true }),
    '13,100 د.ع'
  );
});

test('gift card and reference code generators produce valid canonical formats', () => {
  const giftCode = generateGiftCardCode('gift', (n) => crypto.randomBytes(n));
  assert.match(giftCode, /^DABERHA-GIFT-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(isValidGiftCardCodeFormat(giftCode), true);

  const promoCode = generateGiftCardCode('promo', (n) => crypto.randomBytes(n));
  assert.match(promoCode, /^DABERHA-PROMO-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  assert.equal(normalizeGiftCardCode('  daberha-gift-x8k9-p2m7 '), 'DABERHA-GIFT-X8K9-P2M7');
  assert.match(generateDepositReferenceCode('a1b2c3'), /^DEP-\d{8}-A1B2C3$/);
  assert.match(generateLedgerTxReference('deadbeef'), /^TXN-\d{8}-DEADBEEF$/);
});

test('ledger accounting invariants reject negative balances and arithmetic mismatches', () => {
  assert.equal(
    verifyLedgerEntryInvariant({
      direction: 'credit',
      amountUsdCents: 1000,
      balanceBeforeUsdCents: 500,
      balanceAfterUsdCents: 1500,
    }).valid,
    true
  );

  assert.equal(
    verifyLedgerEntryInvariant({
      direction: 'debit',
      amountUsdCents: 500,
      balanceBeforeUsdCents: 1500,
      balanceAfterUsdCents: 1000,
    }).valid,
    true
  );

  assert.equal(
    verifyLedgerEntryInvariant({
      direction: 'debit',
      amountUsdCents: 2000,
      balanceBeforeUsdCents: 1000,
      balanceAfterUsdCents: -1000,
    }).valid,
    false
  );

  assert.equal(
    verifyLedgerEntryInvariant({
      direction: 'credit',
      amountUsdCents: 500,
      balanceBeforeUsdCents: 1000,
      balanceAfterUsdCents: 2000,
    }).valid,
    false
  );
});

test('proof image validator blocks SVG/XSS and allows safe base64 images; CSV neutralizes formula injection', () => {
  const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal(validateProofImageDataUrl(validPng).valid, true);
  assert.equal(validateProofImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').valid, false);
  assert.equal(validateProofImageDataUrl('javascript:alert(1)').valid, false);

  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");

  const csv = buildGiftCardsCsv([
    {
      code: 'DABERHA-GIFT-X8K9-P2M7',
      batchCode: 'BATCH-1',
      cardCategory: 'gift',
      rewardType: 'balance',
      valueAmount: '10',
      currency: 'USD',
      valueUsdCents: 1000,
      subscriptionTier: null,
      subscriptionDurationDays: null,
      maxRedemptions: 1,
      redeemedCount: 0,
      isActive: true,
      expiresAt: null,
      campaignLabel: '=EVIL',
      createdAt: new Date('2026-12-27T00:00:00Z'),
    },
  ]);
  assert.ok(csv.includes('DABERHA-GIFT-X8K9-P2M7'));
  assert.ok(csv.includes("'=EVIL"));
});

test('TikTok wallet configuration normalizes handles and blocks non-TikTok URLs', () => {
  const safe = normalizeWalletTikTokConfig('Daberha.Official', 'https://www.tiktok.com/@Daberha.Official');
  assert.equal(safe.tiktokHandle, '@Daberha.Official');
  assert.equal(safe.tiktokProfileUrl, 'https://www.tiktok.com/@Daberha.Official');

  const blocked = normalizeWalletTikTokConfig('@Daberha.AI', 'https://evil.example.com/phish');
  assert.equal(blocked.tiktokProfileUrl, 'https://www.tiktok.com/@Daberha.AI');
});
