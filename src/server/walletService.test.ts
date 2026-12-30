import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { after } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { closePool, db } from '../db/index.ts';
import {
  adminLogs,
  users,
  userSubscriptions,
  walletGiftCards,
  walletLedger,
  walletRewardCampaigns,
} from '../db/schema.ts';
import { ensurePlatformSeeded } from './bootstrap.ts';
import {
  adminAdjustUserBalance,
  adminCreateGiftCards,
  adminCreateRewardCampaign,
  adminExportGiftCardsCsv,
  adminReconcileAllWallets,
  adminReverseLedgerEntry,
  adminReviewDepositRequest,
  adminReviewRewardClaim,
  adminToggleGiftCard,
  createDepositRequestForUser,
  getOrCreateUserWallet,
  purchaseSubscriptionFromWallet,
  redeemGiftCardForUser,
  submitDepositProofForUser,
  submitRewardClaimForUser,
  updateUserPreferredCurrency,
  WalletServiceError,
} from './walletService.ts';

const suffix = crypto.randomBytes(4).toString('hex');
const createdUserIds: number[] = [];
const createdGiftCardIds: number[] = [];
const createdCampaignIds: number[] = [];

async function createIsolatedTestUser(label: string, role: 'user' | 'admin' = 'user') {
  const email = `wallet.test.${label}.${suffix}@example.com`;
  const [u] = await db
    .insert(users)
    .values({
      uid: `wallet_test_${label}_${suffix}`,
      email,
      displayName: `Wallet Test ${label}`,
      role,
      planTier: 'free',
      isActive: true,
      emailVerified: true,
    })
    .returning();
  createdUserIds.push(u.id);
  return u;
}

after(async () => {
  try {
    if (createdGiftCardIds.length > 0) {
      await db.delete(walletGiftCards).where(inArray(walletGiftCards.id, createdGiftCardIds));
    }
    if (createdCampaignIds.length > 0) {
      await db.delete(walletRewardCampaigns).where(inArray(walletRewardCampaigns.id, createdCampaignIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(adminLogs).where(inArray(adminLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } finally {
    await closePool();
  }
});

test('Smart Wallet 2.0 end-to-end atomic financial test suite (all 12 core invariants)', async () => {
  await ensurePlatformSeeded();

  const adminUser = await createIsolatedTestUser('admin', 'admin');
  const alice = await createIsolatedTestUser('alice', 'user');
  const bob = await createIsolatedTestUser('bob', 'user');
  const adminActor = { id: adminUser.id, email: adminUser.email, ipAddress: '127.0.0.1' };

  // 1. Wallet creation + auto country detection (Iraq -> IQD) + zero initial balance
  const aliceWallet = await getOrCreateUserWallet(alice.id, { 'cf-ipcountry': 'IQ' });
  assert.equal(aliceWallet.balanceUsdCents, 0, 'New wallet must start at 0 cents');
  assert.equal(aliceWallet.detectedCountryCode, 'IQ');
  assert.equal(aliceWallet.preferredCurrency, 'IQD');

  // 2. Switching display currency MUST NEVER mutate balanceUsdCents
  const switched = await updateUserPreferredCurrency(alice.id, 'SAR');
  assert.equal(switched.currency.code, 'SAR');
  assert.equal(switched.wallet.balanceUsdCents, 0);

  // 3. TikTok Deposit Creation & Proof Submission — NEVER credits balance before Admin approval!
  const depositCreated = await createDepositRequestForUser(alice.id, { amount: 15, currency: 'USD' });
  assert.equal(depositCreated.deposit.status, 'pending');
  assert.equal(depositCreated.deposit.amountUsdCents, 1500);
  assert.match(depositCreated.deposit.referenceCode, /^DEP-\d{8}-[A-F0-9]{6}$/);

  const afterPendingWallet = await getOrCreateUserWallet(alice.id);
  assert.equal(afterPendingWallet.balanceUsdCents, 0, 'Pending deposit must NOT credit balance');

  const proofSubmitted = await submitDepositProofForUser(alice.id, depositCreated.deposit.id, {
    proofReference: 'TK-REF-99881',
    proofNote: 'Transferred $15 via TikTok',
  });
  assert.equal(proofSubmitted.status, 'proof_submitted');

  const afterProofWallet = await getOrCreateUserWallet(alice.id);
  assert.equal(afterProofWallet.balanceUsdCents, 0, 'Proof submission must NOT credit balance');

  // 4a. Admin approves deposit -> atomically credits wallet + writes immutable ledger + blocks double approval
  const approved = await adminReviewDepositRequest(adminActor, depositCreated.deposit.id, {
    action: 'approve',
  });
  assert.equal(approved.deposit.status, 'approved');
  assert.equal(approved.wallet?.balanceUsdCents, 1500);
  assert.equal(approved.ledgerEntry?.direction, 'credit');
  assert.equal(approved.ledgerEntry?.balanceBeforeUsdCents, 0);
  assert.equal(approved.ledgerEntry?.balanceAfterUsdCents, 1500);

  // Double-approval must be strictly rejected
  await assert.rejects(
    () => adminReviewDepositRequest(adminActor, depositCreated.deposit.id, { action: 'approve' }),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'DEPOSIT_ALREADY_APPROVED'
  );

  // 4b. Admin rejects a second deposit -> zero credit
  const deposit2 = await createDepositRequestForUser(alice.id, { amount: 20, currency: 'USD' });
  const rejected = await adminReviewDepositRequest(adminActor, deposit2.deposit.id, {
    action: 'reject',
    rejectionReason: 'Unverified receipt',
  });
  assert.equal(rejected.deposit.status, 'rejected');
  assert.equal((await getOrCreateUserWallet(alice.id)).balanceUsdCents, 1500);

  // 5 & 6. DABERHA Gift Cards (Balance) + CSV Export + Redemption + Abuse Prevention
  const createdGiftBatch = await adminCreateGiftCards(adminActor, {
    count: 2,
    cardCategory: 'gift',
    rewardType: 'balance',
    valueAmount: 10,
    currency: 'USD',
    maxRedemptions: 1,
    campaignLabel: 'LaunchTest',
  });
  for (const c of createdGiftBatch.cards) createdGiftCardIds.push(c.id);
  assert.equal(createdGiftBatch.cards.length, 2);

  const csv = await adminExportGiftCardsCsv(createdGiftBatch.batchCode);
  assert.ok(csv.includes(createdGiftBatch.cards[0].code));

  const card1 = createdGiftBatch.cards[0];
  const card2 = createdGiftBatch.cards[1];

  // Redeem card1 for Alice -> +$10.00 (balance: 1500 -> 2500)
  const redeemed1 = await redeemGiftCardForUser(alice.id, card1.code);
  assert.equal(redeemed1.rewardType, 'balance');
  assert.equal(redeemed1.wallet.balanceUsdCents, 2500);

  // 7. Abuse prevention: duplicate redemption by Alice or Bob on exhausted card MUST fail
  await assert.rejects(
    () => redeemGiftCardForUser(alice.id, card1.code),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'GIFT_CARD_EXHAUSTED'
  );
  await assert.rejects(
    () => redeemGiftCardForUser(bob.id, card1.code),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'GIFT_CARD_EXHAUSTED'
  );

  // Disabled card MUST fail
  await adminToggleGiftCard(adminActor, card2.id, false);
  await assert.rejects(
    () => redeemGiftCardForUser(bob.id, card2.code),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'GIFT_CARD_DISABLED'
  );

  // Promotional Direct Subscription Card (Pro 30 days) for Bob
  const promoSubBatch = await adminCreateGiftCards(adminActor, {
    count: 1,
    cardCategory: 'promo',
    rewardType: 'subscription',
    subscriptionTier: 'pro',
    subscriptionDurationDays: 30,
    maxRedemptions: 1,
    campaignLabel: 'GiveawayPro',
  });
  for (const c of promoSubBatch.cards) createdGiftCardIds.push(c.id);

  const redeemedPromoSub = await redeemGiftCardForUser(bob.id, promoSubBatch.cards[0].code);
  assert.equal(redeemedPromoSub.rewardType, 'subscription');
  assert.equal(redeemedPromoSub.subscription?.planTier, 'pro');
  assert.equal(redeemedPromoSub.subscription?.source, 'promo_gift_card');

  // 8. Rewards Wallet + Anti-Fraud (self-referral blocked, duplicate invitee blocked, approved reward credits wallet)
  const referralCampaign = await adminCreateRewardCampaign(adminActor, {
    titleAr: 'مكافأة دعوة صديق',
    titleEn: 'Referral Bonus',
    descriptionAr: 'ادعُ صديقاً واربح 2 دولار',
    descriptionEn: 'Invite a friend and earn $2',
    category: 'referral',
    rewardAmount: 2,
    currency: 'USD',
    maxTotalClaims: 10,
    maxPerUser: 2,
    requiresApproval: true,
  });
  createdCampaignIds.push(referralCampaign.id);

  // Self-referral MUST be blocked
  await assert.rejects(
    () =>
      submitRewardClaimForUser(alice, referralCampaign.id, {
        referralInviteeEmail: alice.email,
      }),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'SELF_REFERRAL_BLOCKED'
  );

  // Valid referral of Bob -> pending -> Admin approves -> +$2.00 (Alice: 2500 -> 2700)
  const claimRes = await submitRewardClaimForUser(alice, referralCampaign.id, {
    referralInviteeEmail: bob.email,
    proofNote: 'Invited Bob',
  });
  assert.equal(claimRes.autoApproved, false);
  assert.equal(claimRes.claim.status, 'pending');

  // Duplicate claim for same invitee Bob MUST be blocked
  await assert.rejects(
    () =>
      submitRewardClaimForUser(alice, referralCampaign.id, {
        referralInviteeEmail: bob.email,
      }),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'DUPLICATE_REFERRAL_BLOCKED'
  );

  const approvedReward = await adminReviewRewardClaim(adminActor, claimRes.claim.id, {
    action: 'approve',
  });
  assert.equal(approvedReward.claim.status, 'approved');
  assert.equal(approvedReward.wallet?.balanceUsdCents, 2700);

  // 9. Subscription Purchase from Wallet + 10. Negative Balance Prevention + 11. Duplicate Idempotency Prevention
  // Bob has $0 balance -> buying Basic MUST fail with INSUFFICIENT_BALANCE and MUST NOT activate Basic!
  await assert.rejects(
    () => purchaseSubscriptionFromWallet(bob.id, { tierKey: 'basic', durationPreset: '1m' }),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'INSUFFICIENT_BALANCE'
  );

  // Alice has $27.00 -> buys Basic 1m with idempotency key
  const purchaseKey = `idem_${suffix}`;
  const subPurchase1 = await purchaseSubscriptionFromWallet(alice.id, {
    tierKey: 'basic',
    durationPreset: '1m',
    idempotencyKey: purchaseKey,
  });
  assert.equal(subPurchase1.idempotentReplay, false);
  assert.equal(subPurchase1.subscription?.planTier, 'basic');
  assert.equal(subPurchase1.subscription?.source, 'wallet');
  const aliceBalanceAfterPurchase = subPurchase1.wallet.balanceUsdCents;
  assert.ok(aliceBalanceAfterPurchase < 2700 && aliceBalanceAfterPurchase >= 0);

  // Replaying the EXACT same idempotencyKey MUST NOT double-debit!
  const subPurchaseReplay = await purchaseSubscriptionFromWallet(alice.id, {
    tierKey: 'basic',
    durationPreset: '1m',
    idempotencyKey: purchaseKey,
  });
  assert.equal(subPurchaseReplay.idempotentReplay, true);
  assert.equal((await getOrCreateUserWallet(alice.id)).balanceUsdCents, aliceBalanceAfterPurchase);

  // Verify Alice's active subscription in DB
  const [aliceActiveSub] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, alice.id));
  assert.equal(aliceActiveSub.planTier, 'basic');

  // 10b. Admin manual debit exceeding balance MUST fail (zero negative balances allowed!)
  await assert.rejects(
    () =>
      adminAdjustUserBalance(adminActor, alice.id, {
        direction: 'debit',
        amount: 9999,
        currency: 'USD',
        reason: 'Testing negative guard',
      }),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'INSUFFICIENT_BALANCE'
  );

  // 12. Central Ledger Immutability, Documented Reversal & Reconciliation
  const adminBonus = await adminAdjustUserBalance(adminActor, alice.id, {
    direction: 'credit',
    amount: 5,
    currency: 'USD',
    reason: 'Manual adjustment test',
  });
  assert.equal(adminBonus.wallet.balanceUsdCents, aliceBalanceAfterPurchase + 500);

  // Reverse the admin bonus -> original row remains intact (status='reversed'), counter-entry created, balance restored!
  const reversed = await adminReverseLedgerEntry(
    adminActor,
    adminBonus.ledgerEntry.id,
    'Reversing test adjustment'
  );
  assert.equal(reversed.original.status, 'reversed');
  assert.equal(reversed.reversalEntry.txType, 'reversal');
  assert.equal(reversed.reversalEntry.direction, 'debit');
  assert.equal(reversed.reversalEntry.reversalOfLedgerId, adminBonus.ledgerEntry.id);
  assert.equal(reversed.wallet.balanceUsdCents, aliceBalanceAfterPurchase);

  // Double-reversal MUST fail
  await assert.rejects(
    () => adminReverseLedgerEntry(adminActor, adminBonus.ledgerEntry.id, 'Duplicate reversal'),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'ALREADY_REVERSED'
  );

  // Verify ledger rows were NEVER deleted
  const aliceLedgerRows = await db
    .select()
    .from(walletLedger)
    .where(eq(walletLedger.userId, alice.id));
  assert.ok(aliceLedgerRows.length >= 6, 'All ledger entries including reversed original + reversal must remain');

  // Full platform wallet-vs-ledger reconciliation MUST be 100% balanced!
  const reconcile = await adminReconcileAllWallets();
  assert.equal(reconcile.isBalanced, true, `Expected balanced ledger, discrepancies: ${JSON.stringify(reconcile.discrepancies)}`);
  assert.equal(reconcile.discrepanciesCount, 0);
});
