import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  bio: text('bio'),
  role: text('role').notNull().default('user'), // 'user' | 'admin'
  planTier: text('plan_tier').notNull().default('free'), // 'free' | 'advanced' | 'pro'
  isActive: boolean('is_active').notNull().default(true),
  emailVerified: boolean('email_verified').notNull().default(false),
  resetTokenHash: text('reset_token_hash'),
  resetTokenExpires: timestamp('reset_token_expires'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  dialect: text('dialect').notNull().default('iraqi'),
  toolType: text('tool_type').notNull().default('chat'),
  isPinned: boolean('is_pinned').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  attachmentName: text('attachment_name'),
  imageDataUrl: text('image_data_url'),
  rating: text('rating'), // 'up' | 'down' | null
  modelUsed: text('model_used'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  toolSlug: text('tool_slug').notNull(),
  title: text('title').notNull(),
  inputSummary: text('input_summary').notNull(),
  outputContent: text('output_content').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const generatedImages = pgTable('generated_images', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  prompt: text('prompt').notNull(),
  style: text('style').notNull().default('realistic'),
  aspectRatio: text('aspect_ratio').notNull().default('1:1'),
  quality: text('quality').notNull().default('standard'),
  imageDataUrl: text('image_data_url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const uploadedFiles = pgTable('uploaded_files', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  toolSlug: text('tool_slug').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  tierKey: text('tier_key').notNull().unique(), // 'free' | 'basic' | 'pro' | 'ultra'
  nameAr: text('name_ar').notNull(),
  audienceAr: text('audience_ar').notNull(),
  priceMonthlyUsd: integer('price_monthly_usd').notNull().default(0),
  priceIqd: integer('price_iqd').notNull().default(0),
  durationDays: integer('duration_days').notNull().default(30),
  currency: text('currency').notNull().default('USD'),
  priorityLevel: integer('priority_level').notNull().default(1),
  dailyRequestLimit: integer('daily_request_limit').notNull().default(25),
  imageLimitDaily: integer('image_limit_daily').notNull().default(5),
  videoLimitDaily: integer('video_limit_daily').notNull().default(2),
  maxProjects: integer('max_projects').notNull().default(15),
  featuresJson: text('features_json').notNull(),
  entitlementsJson: text('entitlements_json'),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userSubscriptions = pgTable('user_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  planTier: text('plan_tier').notNull().default('free'), // 'free' | 'basic' | 'pro' | 'ultra'
  status: text('status').notNull().default('active'), // 'active' | 'suspended' | 'expired' | 'cancelled'
  startsAt: timestamp('starts_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  autoRenew: boolean('auto_renew').notNull().default(false),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  lastPaymentId: integer('last_payment_id'),
  orderId: integer('order_id'),
  grantedByAdminId: integer('granted_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  source: text('source').notNull().default('manual'), // 'manual_admin' | 'manual_order' | 'gateway'
  adminNote: text('admin_note'),
  pausedAt: timestamp('paused_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptionOrders = pgTable('subscription_orders', {
  id: serial('id').primaryKey(),
  orderCode: text('order_code').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  planTier: text('plan_tier').notNull(), // 'basic' | 'pro' | 'ultra'
  planNameSnapshot: text('plan_name_snapshot').notNull(),
  durationDays: integer('duration_days').notNull().default(30),
  durationLabel: text('duration_label').notNull(),
  amountUsd: integer('amount_usd').notNull(), // Immutable snapshot at creation time
  currency: text('currency').notNull().default('USD'),
  status: text('status').notNull().default('pending'), // 'pending' | 'awaiting_payment' | 'payment_verification' | 'approved' | 'rejected' | 'cancelled'
  paymentMethod: text('payment_method').notNull().default('amanat_tiktok'),
  tiktokHandle: text('tiktok_handle').notNull().default('@Daberha.AI'),
  transferReference: text('transfer_reference'),
  userTransferNote: text('user_transfer_note'),
  paymentProofSubmittedAt: timestamp('payment_proof_submitted_at'),
  reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewedByAdminEmail: text('reviewed_by_admin_email'),
  reviewedAt: timestamp('reviewed_at'),
  rejectionReason: text('rejection_reason'),
  approvedDurationDays: integer('approved_duration_days'),
  activatedSubscriptionId: integer('activated_subscription_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userNotifications = pgTable('user_notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull(), // 'subscription_approved' | 'subscription_granted' | 'subscription_updated' | 'subscription_suspended' | 'subscription_reactivated' | 'subscription_cancelled' | 'subscription_expired' | 'order_rejected'
  titleAr: text('title_ar').notNull(),
  bodyAr: text('body_ar').notNull(),
  metadataJson: text('metadata_json'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  referenceId: text('reference_id').unique(),
  subscriptionId: integer('subscription_id'),
  planTier: text('plan_tier').notNull(),
  amountUsd: integer('amount_usd').notNull().default(0),
  amountIqd: integer('amount_iqd').notNull().default(0),
  durationDays: integer('duration_days').notNull().default(30),
  currency: text('currency').notNull().default('IQD'),
  gateway: text('gateway').notNull().default('qicard'),
  status: text('status').notNull().default('pending'), // 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'refunded'
  externalRef: text('external_ref'),
  gatewayPaymentId: text('gateway_payment_id'),
  checkoutUrl: text('checkout_url'),
  failureReason: text('failure_reason'),
  verifiedAt: timestamp('verified_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const paymentWebhookEvents = pgTable('payment_webhook_events', {
  id: serial('id').primaryKey(),
  provider: text('provider').notNull().default('qicard'),
  eventHash: text('event_hash').notNull().unique(),
  referenceId: text('reference_id'),
  externalPaymentId: text('external_payment_id'),
  status: text('status'),
  signatureValid: boolean('signature_valid').notNull().default(false),
  processed: boolean('processed').notNull().default(false),
  payloadSummary: text('payload_summary'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usageLogs = pgTable('usage_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  toolSlug: text('tool_slug').notNull(),
  modelName: text('model_name').notNull(),
  status: text('status').notNull().default('success'),
  tokensEstimate: integer('tokens_estimate').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  preferredLanguage: text('preferred_language').notNull().default('ar'),
  preferredDialect: text('preferred_dialect').notNull().default('iraqi'),
  notificationsEnabled: boolean('notifications_enabled').notNull().default(true),
  memoryAutoSave: boolean('memory_auto_save').notNull().default(true),
  memoryEnabled: boolean('memory_enabled').notNull().default(true),
  personalIntelligenceEnabled: boolean('personal_intelligence_enabled').notNull().default(true),
  responseStyle: text('response_style').notNull().default('balanced'), // 'concise' | 'balanced' | 'detailed'
  strictFreeMode: boolean('strict_free_mode').notNull().default(false),
  themePreference: text('theme_preference').notNull().default('default'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const toolsConfig = pgTable('tools_config', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  category: text('category').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(true),
  isFeatured: boolean('is_featured').notNull().default(false),
  isNew: boolean('is_new').notNull().default(false),
  minTier: text('min_tier').notNull().default('free'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const announcements = pgTable('announcements', {
  id: serial('id').primaryKey(),
  titleAr: text('title_ar').notNull(),
  bodyAr: text('body_ar').notNull(),
  placement: text('placement').notNull().default('banner'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportReports = pgTable('support_reports', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  email: text('email').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull().default('support'),
  status: text('status').notNull().default('open'), // 'open' | 'in_progress' | 'resolved'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const siteSettings = pgTable('site_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminLogs = pgTable('admin_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  ipAddress: text('ip_address'),
  severity: text('severity').notNull().default('info'), // 'info' | 'warning' | 'security'
  details: text('details'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pmProjects = pgTable('pm_projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  projectType: text('project_type').notNull().default('general'), // 'website' | 'app' | 'brand' | 'business' | 'content' | 'document' | 'code' | 'research' | 'general'
  status: text('status').notNull().default('in_progress'), // 'draft' | 'in_progress' | 'completed' | 'archived'
  isSaved: boolean('is_saved').notNull().default(false),
  language: text('language').notNull().default('ar'), // 'ar' | 'en'
  ideaPlanJson: text('idea_plan_json'), // Editable Smart Idea Engine plan
  artifactsJson: text('artifacts_json'), // Generated website files, app tree, brand kit, code snapshots, etc.
  decisionsJson: text('decisions_json'), // Key architecture/business decisions
  techStackJson: text('tech_stack_json'), // Tech stack tags
  progressPercent: integer('progress_percent').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pmTasks = pgTable('pm_tasks', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .references(() => pmProjects.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  phase: text('phase').notNull().default('التخطيط'),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  agentKey: text('agent_key').notNull().default('project_manager'),
  stepOrder: integer('step_order').notNull().default(1),
  status: text('status').notNull().default('pending'), // 'pending' | 'running' | 'paused' | 'completed' | 'failed'
  outputContent: text('output_content'),
  errorMessage: text('error_message'),
  editLogJson: text('edit_log_json'),
  modelUsed: text('model_used'),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pmMemoryEntries = pgTable('pm_memory_entries', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .references(() => pmProjects.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  entryType: text('entry_type').notNull().default('note'), // 'description' | 'decision' | 'chat' | 'code' | 'edit' | 'file' | 'agent_report' | 'note'
  title: text('title').notNull(),
  content: text('content').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pmProjectFiles = pgTable('pm_project_files', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => pmProjects.id, { onDelete: 'cascade' }),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(), // 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'csv' | 'txt' | 'image'
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  extractedText: text('extracted_text').notNull().default(''),
  summaryText: text('summary_text'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pmAgentRuns = pgTable('pm_agent_runs', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => pmProjects.id, { onDelete: 'set null' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  agentKey: text('agent_key').notNull(),
  goal: text('goal').notNull(),
  status: text('status').notNull().default('completed'), // 'completed' | 'failed'
  provider: text('provider').notNull().default('auto'),
  modelUsed: text('model_used'),
  logJson: text('log_json'),
  reportContent: text('report_content'),
  errorMessage: text('error_message'),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – PROFESSIONAL SUPPORT & LIVE TICKET SYSTEM 2.0
// ============================================================

export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  ticketCode: text('ticket_code').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  userEmail: text('user_email').notNull(),
  source: text('source').notNull().default('user'), // 'user' | 'ai_monitoring'
  reporterName: text('reporter_name'), // e.g. 'DABERHA AI Monitoring' for automated monitoring tickets
  subject: text('subject').notNull(),
  category: text('category').notNull().default('other'), // 'technical' | 'ai' | 'content' | 'account' | 'billing' | 'suggestion' | 'other'
  status: text('status').notNull().default('new'), // 'new' | 'in_progress' | 'resolved' | 'closed'
  priority: text('priority').notNull().default('medium'), // 'low' | 'medium' | 'high' | 'urgent'
  isArchived: boolean('is_archived').notNull().default(false),
  lastMessageAt: timestamp('last_message_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const supportMessages = pgTable('support_messages', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id')
    .references(() => supportTickets.id, { onDelete: 'cascade' })
    .notNull(),
  senderId: integer('sender_id').references(() => users.id, { onDelete: 'set null' }),
  senderRole: text('sender_role').notNull(), // 'user' | 'admin'
  messageContent: text('message_content').notNull(),
  attachmentName: text('attachment_name'),
  attachmentMime: text('attachment_mime'),
  attachmentDataUrl: text('attachment_data_url'),
  readAt: timestamp('read_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportInternalNotes = pgTable('support_internal_notes', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id')
    .references(() => supportTickets.id, { onDelete: 'cascade' })
    .notNull(),
  adminId: integer('admin_id').references(() => users.id, { onDelete: 'set null' }),
  noteContent: text('note_content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportNotifications = pgTable('support_notifications', {
  id: serial('id').primaryKey(),
  recipientId: integer('recipient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  ticketId: integer('ticket_id')
    .references(() => supportTickets.id, { onDelete: 'cascade' })
    .notNull(),
  notificationType: text('notification_type').notNull(), // 'new_ticket' | 'user_reply' | 'admin_reply' | 'status_changed'
  titleAr: text('title_ar').notNull(),
  bodyAr: text('body_ar').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – ADVANCED EMAIL OTP LOGIN & DELIVERY LOGS
// ============================================================

export const authOtpChallenges = pgTable('auth_otp_challenges', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  email: text('email').notNull(),
  challengeTokenHash: text('challenge_token_hash').notNull().unique(),
  otpSalt: text('otp_salt').notNull(),
  otpHash: text('otp_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5),
  expiresAt: timestamp('expires_at').notNull(),
  resendAvailableAt: timestamp('resend_available_at').notNull(),
  usedAt: timestamp('used_at'),
  invalidatedAt: timestamp('invalidated_at'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const otpDeliveryLogs = pgTable('otp_delivery_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  recipientEmail: text('recipient_email').notNull(),
  eventType: text('event_type').notNull(), // 'send' | 'resend' | 'verify_success' | 'verify_failed' | 'blocked' | 'config_error'
  status: text('status').notNull(), // 'sent' | 'failed' | 'not_configured' | 'verified' | 'rejected'
  provider: text('provider').notNull().default('none'), // 'resend' | 'smtp' | 'none'
  errorMessage: text('error_message'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – NEXT GENERATION SUPER PLATFORM 2026 TABLES
// ============================================================

export const superAgentRuns = pgTable('super_agent_runs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => pmProjects.id, { onDelete: 'set null' }),
  mode: text('mode').notNull().default('smart'), // 'quick' | 'smart' | 'deep_research' | 'professional' | 'autonomous'
  status: text('status').notNull().default('running'), // 'running' | 'paused' | 'completed' | 'failed'
  goal: text('goal').notNull(),
  language: text('language').notNull().default('ar'),
  planJson: text('plan_json'),
  stepsJson: text('steps_json'),
  agentsUsedJson: text('agents_used_json'),
  qualityReviewJson: text('quality_review_json'),
  sourcesJson: text('sources_json'),
  finalOutput: text('final_output'),
  errorMessage: text('error_message'),
  totalDurationMs: integer('total_duration_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userMemories = pgTable('user_memories', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => pmProjects.id, { onDelete: 'cascade' }),
  sourceConversationId: integer('source_conversation_id').references(() => conversations.id, {
    onDelete: 'set null',
  }),
  scope: text('scope').notNull().default('user'), // 'user' | 'project'
  category: text('category').notNull().default('context'), // 'preference' | 'fact' | 'context' | 'summary' | 'decision'
  title: text('title').notNull(),
  content: text('content').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  importance: integer('importance').notNull().default(3),
  autoSaved: boolean('auto_saved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – PERSONAL INTELLIGENCE: TASK CONTINUITY & SELF-IMPROVEMENT
// ============================================================

export const persistentTasks = pgTable('persistent_tasks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => pmProjects.id, { onDelete: 'set null' }),
  conversationId: integer('conversation_id').references(() => conversations.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  goal: text('goal').notNull(),
  language: text('language').notNull().default('ar'),
  status: text('status').notNull().default('draft'), // 'draft' | 'in_progress' | 'awaiting_approval' | 'paused' | 'completed' | 'failed'
  stepsJson: text('steps_json').notNull().default('[]'),
  completedStepsCount: integer('completed_steps_count').notNull().default(0),
  totalStepsCount: integer('total_steps_count').notNull().default(0),
  currentStepIndex: integer('current_step_index').notNull().default(0),
  requiresApproval: boolean('requires_approval').notNull().default(false),
  approvalReasonAr: text('approval_reason_ar'),
  approvedAt: timestamp('approved_at'),
  lastError: text('last_error'),
  resultSummary: text('result_summary'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const platformImprovementSuggestions = pgTable('platform_improvement_suggestions', {
  id: serial('id').primaryKey(),
  fingerprint: text('fingerprint').notNull().unique(),
  category: text('category').notNull(), // 'slow_model' | 'recurring_error' | 'unstable_workflow' | 'routing_optimization'
  severity: text('severity').notNull().default('medium'), // 'low' | 'medium' | 'high'
  titleAr: text('title_ar').notNull(),
  diagnosisAr: text('diagnosis_ar').notNull(),
  proposedActionAr: text('proposed_action_ar').notNull(),
  affectedTarget: text('affected_target').notNull(),
  metricsJson: text('metrics_json').notNull().default('{}'),
  regressionCheckStatus: text('regression_check_status').notNull().default('not_run'), // 'not_run' | 'passed' | 'failed'
  regressionReportJson: text('regression_report_json'),
  status: text('status').notNull().default('open'), // 'open' | 'approved_for_manual_action' | 'dismissed' | 'resolved'
  reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewedByAdminEmail: text('reviewed_by_admin_email'),
  adminNote: text('admin_note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const codingSandboxProjects = pgTable('coding_sandbox_projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  framework: text('framework').notNull().default('javascript'), // 'html' | 'javascript' | 'typescript'
  filesJson: text('files_json').notNull(), // JSON array of { path, content, language }
  versionsJson: text('versions_json').notNull().default('[]'), // JSON array of snapshots
  lastTestResultJson: text('last_test_result_json'),
  docsMarkdown: text('docs_markdown'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const automationWorkflows = pgTable('automation_workflows', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => pmProjects.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  triggerType: text('trigger_type').notNull().default('manual'), // 'manual' | 'scheduled_ready'
  requiresApproval: boolean('requires_approval').notNull().default(true),
  stepsJson: text('steps_json').notNull(), // JSON array of workflow step definitions
  lastStatus: text('last_status').notNull().default('idle'), // 'idle' | 'running' | 'completed' | 'failed'
  lastOutputJson: text('last_output_json'),
  runCount: integer('run_count').notNull().default(0),
  lastRunAt: timestamp('last_run_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI MEGA GIVEAWAY 2026 — Official Giveaway System
// ============================================================

export const giveaways = pgTable('giveaways', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  headlineAr: text('headline_ar').notNull(),
  descriptionAr: text('description_ar').notNull(),
  prizeTier: text('prize_tier').notNull().default('ultra'),
  prizeDurationMonths: integer('prize_duration_months').notNull().default(6),
  prizeDurationDays: integer('prize_duration_days').notNull().default(180),
  timezone: text('timezone').notNull().default('Asia/Baghdad'),
  registrationStartsAt: timestamp('registration_starts_at').notNull(),
  registrationEndsAt: timestamp('registration_ends_at').notNull(),
  drawScheduledAt: timestamp('draw_scheduled_at').notNull(),
  registrationManuallyClosed: boolean('registration_manually_closed').notNull().default(false),
  entriesFrozenAt: timestamp('entries_frozen_at'),
  frozenParticipantsCount: integer('frozen_participants_count'),
  frozenSnapshotHash: text('frozen_snapshot_hash'),
  status: text('status').notNull().default('scheduled'), // 'scheduled' | 'drawing' | 'completed'
  drawStartedAt: timestamp('draw_started_at'),
  drawCompletedAt: timestamp('draw_completed_at'),
  winnerEntryId: integer('winner_entry_id'),
  winnerUserId: integer('winner_user_id').references(() => users.id, { onDelete: 'set null' }),
  winnerDisplayName: text('winner_display_name'),
  winnerEntryCode: text('winner_entry_code'),
  prizeGrantedAt: timestamp('prize_granted_at'),
  prizeSubscriptionId: integer('prize_subscription_id').references(() => userSubscriptions.id, {
    onDelete: 'set null',
  }),
  publicAnnouncementId: integer('public_announcement_id').references(() => announcements.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const giveawayEntries = pgTable(
  'giveaway_entries',
  {
    id: serial('id').primaryKey(),
    giveawayId: integer('giveaway_id')
      .references(() => giveaways.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }), // NULL for virtual participants — zero auth accounts created
    participantKey: text('participant_key').notNull(), // Unique independent ID per participant (usr_<id> or vp_<uuid>)
    isVirtual: boolean('is_virtual').notNull().default(false),
    entryCode: text('entry_code').notNull().unique(),
    displayNameSnapshot: text('display_name_snapshot').notNull(),
    emailSnapshot: text('email_snapshot').notNull(),
    isEligible: boolean('is_eligible').notNull().default(true),
    frozenRank: integer('frozen_rank'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('giveaway_entries_giveaway_user_uidx').on(table.giveawayId, table.userId),
    uniqueIndex('giveaway_entries_giveaway_participant_key_uidx').on(
      table.giveawayId,
      table.participantKey
    ),
    uniqueIndex('giveaway_entries_giveaway_email_uidx').on(table.giveawayId, table.emailSnapshot),
  ]
);

export const giveawayDraws = pgTable('giveaway_draws', {
  id: serial('id').primaryKey(),
  giveawayId: integer('giveaway_id')
    .references(() => giveaways.id, { onDelete: 'cascade' })
    .notNull()
    .unique(), // Strictly at most ONE draw per giveaway — prevents re-draw at DB level
  initiatedByAdminId: integer('initiated_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  initiatedByAdminEmail: text('initiated_by_admin_email').notNull(),
  frozenEntriesCount: integer('frozen_entries_count').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  randomIndex: integer('random_index').notNull(),
  winnerEntryId: integer('winner_entry_id')
    .references(() => giveawayEntries.id, { onDelete: 'restrict' })
    .notNull(),
  winnerUserId: integer('winner_user_id').references(() => users.id, { onDelete: 'restrict' }), // Nullable when a virtual participant wins
  winnerDisplayName: text('winner_display_name').notNull(),
  winnerEntryCode: text('winner_entry_code').notNull(),
  wheelSpinDurationMs: integer('wheel_spin_duration_ms').notNull().default(8500),
  status: text('status').notNull().default('spinning'), // 'spinning' | 'completed'
  startedAt: timestamp('started_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const giveawayPrizeGrants = pgTable('giveaway_prize_grants', {
  id: serial('id').primaryKey(),
  giveawayId: integer('giveaway_id')
    .references(() => giveaways.id, { onDelete: 'cascade' })
    .notNull()
    .unique(), // Strictly ONE prize grant per giveaway — prevents double grant at DB level
  drawId: integer('draw_id')
    .references(() => giveawayDraws.id, { onDelete: 'restrict' })
    .notNull()
    .unique(),
  winnerEntryId: integer('winner_entry_id').references(() => giveawayEntries.id, {
    onDelete: 'restrict',
  }),
  winnerUserId: integer('winner_user_id').references(() => users.id, { onDelete: 'restrict' }), // Nullable for virtual winner
  planTier: text('plan_tier').notNull().default('ultra'),
  durationDays: integer('duration_days').notNull().default(180),
  subscriptionId: integer('subscription_id').references(() => userSubscriptions.id, {
    onDelete: 'restrict',
  }), // Active user_subscriptions row for real user winners
  subscriptionSource: text('subscription_source').notNull().default('GIVEAWAY'),
  startsAt: timestamp('starts_at').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  grantedByAdminId: integer('granted_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const giveawayAuditLogs = pgTable('giveaway_audit_logs', {
  id: serial('id').primaryKey(),
  giveawayId: integer('giveaway_id')
    .references(() => giveaways.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  action: text('action').notNull(),
  details: text('details').notNull(),
  metadataJson: text('metadata_json'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – AUTOMATED VIRTUAL PARTICIPANT GENERATOR
// Strictly isolated from real users (`users`) and the official draw (`giveaway_entries`)
// ============================================================

export const automatedVirtualParticipants = pgTable(
  'automated_virtual_participants',
  {
    id: serial('id').primaryKey(),
    giveawaySlug: text('giveaway_slug').notNull().default('mega-giveaway-2026'),
    sequenceNumber: integer('sequence_number').notNull(),
    participantUid: text('participant_uid').notNull().unique(), // Unique ID e.g. avp_<uuid>
    recordCode: text('record_code').notNull().unique(), // Unique code e.g. VP-000001-XXXX
    displayName: text('display_name').notNull(),
    email: text('email').notNull().unique(), // Strictly RFC 2606 test domains (example.com / .org / .net)
    includedInRealDraw: boolean('included_in_real_draw').notNull().default(false),
    batchRunId: text('batch_run_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('automated_vp_slug_seq_uidx').on(table.giveawaySlug, table.sequenceNumber),
  ]
);

export const virtualParticipantWorkerState = pgTable('virtual_participant_worker_state', {
  id: serial('id').primaryKey(),
  workerKey: text('worker_key').notNull().unique().default('mega-giveaway-2026'),
  status: text('status').notNull().default('running'), // 'stopped' | 'running' | 'emergency_stopped' | 'completed' | 'error'
  intervalMs: integer('interval_ms').notNull().default(5000), // Default: 5 participants every 5 seconds (= 1/sec)
  batchSize: integer('batch_size').notNull().default(5), // Default: 5 participants per tick
  maxCount: integer('max_count').notNull().default(100_000_000), // Effectively unlimited until Thursday 2026-12-17 23:59:59 Baghdad
  addedCount: integer('added_count').notNull().default(0),
  lastGeneratedId: integer('last_generated_id'),
  lastGeneratedUid: text('last_generated_uid'),
  lastGeneratedSequence: integer('last_generated_sequence').notNull().default(0),
  lastGeneratedAt: timestamp('last_generated_at'),
  emergencyStopped: boolean('emergency_stopped').notNull().default(false),
  consecutiveErrors: integer('consecutive_errors').notNull().default(0),
  lastError: text('last_error'),
  realDrawIsolated: boolean('real_draw_isolated').notNull().default(false),
  includeInOfficialDraw: boolean('include_in_official_draw').notNull().default(true),
  startedByAdminEmail: text('started_by_admin_email'),
  startedAt: timestamp('started_at'),
  stoppedAt: timestamp('stopped_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const virtualParticipantWorkerLogs = pgTable('virtual_participant_worker_logs', {
  id: serial('id').primaryKey(),
  workerKey: text('worker_key').notNull().default('mega-giveaway-2026'),
  eventType: text('event_type').notNull(), // 'START' | 'STOP' | 'EMERGENCY_STOP' | 'CONFIG_UPDATED' | 'PARTICIPANT_ADDED' | 'MAX_REACHED' | 'SERVER_RESUMED' | 'RESET' | 'ERROR'
  actorEmail: text('actor_email'),
  messageAr: text('message_ar').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI API CENTER – FREE DEVELOPER PLATFORM
// ============================================================

export const apiPlanLimits = pgTable('api_plan_limits', {
  id: serial('id').primaryKey(),
  planTier: text('plan_tier').notNull().unique(), // 'free' | 'basic' | 'advanced' | 'pro' | 'ultra'
  displayNameEn: text('display_name_en').notNull(),
  displayNameAr: text('display_name_ar').notNull(),
  maxKeys: integer('max_keys').notNull().default(1),
  dailyRequestLimit: integer('daily_request_limit').notNull().default(100),
  rpmLimit: integer('rpm_limit').notNull().default(20),
  updatedByAdminEmail: text('updated_by_admin_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const apiKeys = pgTable('api_keys', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  keyPrefix: text('key_prefix').notNull(), // e.g. 'dbr_live_a1b2c3'
  keyLast4: text('key_last4').notNull(), // last 4 visible chars only
  keyHash: text('key_hash').notNull().unique(), // SHA-256 hex digest only (never plaintext)
  status: text('status').notNull().default('active'), // 'active' | 'revoked'
  totalRequests: integer('total_requests').notNull().default(0),
  lastUsedAt: timestamp('last_used_at'),
  lastUsedIpHash: text('last_used_ip_hash'),
  revokedAt: timestamp('revoked_at'),
  revokedBy: text('revoked_by'), // 'user' | 'admin'
  revokeReason: text('revoke_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const apiDailyUsage = pgTable(
  'api_daily_usage',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    usageDateBaghdad: text('usage_date_baghdad').notNull(), // 'YYYY-MM-DD' in Asia/Baghdad
    usedRequests: integer('used_requests').notNull().default(0),
    successRequests: integer('success_requests').notNull().default(0),
    failedRequests: integer('failed_requests').notNull().default(0),
    tokensEstimate: integer('tokens_estimate').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('api_daily_usage_user_date_uidx').on(table.userId, table.usageDateBaghdad),
  ]
);

export const apiRequestLogs = pgTable('api_request_logs', {
  id: serial('id').primaryKey(),
  requestId: text('request_id').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  apiKeyId: integer('api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
  endpoint: text('endpoint').notNull().default('/api/v1/chat/completions'),
  requestedModel: text('requested_model').notNull().default('auto'),
  resolvedModel: text('resolved_model'),
  provider: text('provider'),
  isStream: boolean('is_stream').notNull().default(false),
  httpStatus: integer('http_status').notNull().default(200),
  status: text('status').notNull().default('success'), // 'success' | 'error'
  errorCode: text('error_code'),
  latencyMs: integer('latency_ms').notNull().default(0),
  promptTokensEst: integer('prompt_tokens_est').notNull().default(0),
  completionTokensEst: integer('completion_tokens_est').notNull().default(0),
  ipHash: text('ip_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const apiModelConfigs = pgTable('api_model_configs', {
  id: serial('id').primaryKey(),
  modelSlug: text('model_slug').notNull().unique(),
  displayName: text('display_name').notNull(),
  provider: text('provider').notNull(), // 'auto' | 'gemini' | 'groq' | 'openrouter' | 'gpt' | 'daberha-ultra'
  backingEngine: text('backing_engine').notNull(), // DaberhaEngineId
  descriptionAr: text('description_ar').notNull(),
  descriptionEn: text('description_en').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(true),
  isFreeVerified: boolean('is_free_verified').notNull().default(true),
  freePolicyNoteAr: text('free_policy_note_ar').notNull(),
  freePolicyNoteEn: text('free_policy_note_en').notNull(),
  priorityOrder: integer('priority_order').notNull().default(10),
  updatedByAdminEmail: text('updated_by_admin_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const apiAccountControls = pgTable('api_account_controls', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  isApiSuspended: boolean('is_api_suspended').notNull().default(false),
  suspendReason: text('suspend_reason'),
  suspendedByAdminEmail: text('suspended_by_admin_email'),
  suspendedAt: timestamp('suspended_at'),
  customRpmOverride: integer('custom_rpm_override'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const apiAuditLogs = pgTable('api_audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  apiKeyId: integer('api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  details: text('details').notNull(),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – AUTONOMOUS QA & SITE INTELLIGENCE MONITORING AGENT
// ============================================================

export const aiMonitoringSettings = pgTable('ai_monitoring_settings', {
  id: serial('id').primaryKey(),
  agentKey: text('agent_key').notNull().unique(), // 'site_intelligence_agent'
  agentName: text('agent_name').notNull().default('DABERHA AI Site Intelligence Agent'),
  status: text('status').notNull().default('active'), // 'active' | 'paused' | 'error'
  intervalMinutes: integer('interval_minutes').notNull().default(15),
  isRunning: boolean('is_running').notNull().default(false),
  lockOwner: text('lock_owner'),
  lockExpiresAt: timestamp('lock_expires_at'),
  lastRunAt: timestamp('last_run_at'),
  nextRunAt: timestamp('next_run_at'),
  lastRunStatus: text('last_run_status'), // 'completed' | 'failed'
  lastError: text('last_error'),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  totalRuns: integer('total_runs').notNull().default(0),
  totalErrorsDetected: integer('total_errors_detected').notNull().default(0),
  totalTicketsCreated: integer('total_tickets_created').notNull().default(0),
  totalSuggestionsCreated: integer('total_suggestions_created').notNull().default(0),
  totalDuplicatesPrevented: integer('total_duplicates_prevented').notNull().default(0),
  totalTicketsReopened: integer('total_tickets_reopened').notNull().default(0),
  updatedByAdminEmail: text('updated_by_admin_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiMonitoringRuns = pgTable('ai_monitoring_runs', {
  id: serial('id').primaryKey(),
  runCode: text('run_code').notNull().unique(),
  triggerSource: text('trigger_source').notNull().default('scheduler'), // 'scheduler' | 'cloud_scheduler' | 'manual_admin' | 'retry'
  triggeredByEmail: text('triggered_by_email'),
  status: text('status').notNull().default('running'), // 'running' | 'completed' | 'failed'
  startedAt: timestamp('started_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
  durationMs: integer('duration_ms').notNull().default(0),
  checksTotal: integer('checks_total').notNull().default(0),
  checksPassed: integer('checks_passed').notNull().default(0),
  checksFailed: integer('checks_failed').notNull().default(0),
  aiModelUsed: text('ai_model_used'),
  aiProviderUsed: text('ai_provider_used'),
  aiAnalysisSucceeded: boolean('ai_analysis_succeeded').notNull().default(false),
  errorsDetected: integer('errors_detected').notNull().default(0),
  ticketsCreated: integer('tickets_created').notNull().default(0),
  suggestionsCreated: integer('suggestions_created').notNull().default(0),
  duplicatesPrevented: integer('duplicates_prevented').notNull().default(0),
  ticketsReopened: integer('tickets_reopened').notNull().default(0),
  summaryAr: text('summary_ar'),
  metricsJson: text('metrics_json'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiMonitoringIssues = pgTable('ai_monitoring_issues', {
  id: serial('id').primaryKey(),
  fingerprint: text('fingerprint').notNull().unique(),
  issueType: text('issue_type').notNull(), // 'Bug Report' | 'Technical Issue' | 'Feature Request' | 'UI/UX Improvement' | 'Performance Issue' | 'Security Finding'
  checkCategory: text('check_category').notNull(),
  priority: text('priority').notNull().default('medium'), // 'low' | 'medium' | 'high' | 'urgent'
  affectedPage: text('affected_page').notNull(),
  title: text('title').notNull(),
  normalizedTitle: text('normalized_title').notNull(),
  description: text('description').notNull(),
  lastEvidence: text('last_evidence'),
  proposedSolution: text('proposed_solution'),
  supportTicketId: integer('support_ticket_id').references(() => supportTickets.id, {
    onDelete: 'set null',
  }),
  supportTicketCode: text('support_ticket_code'),
  occurrences: integer('occurrences').notNull().default(1),
  reopenCount: integer('reopen_count').notNull().default(0),
  status: text('status').notNull().default('open'), // 'open' | 'resolved' | 'closed'
  firstDetectedAt: timestamp('first_detected_at').defaultNow().notNull(),
  lastDetectedAt: timestamp('last_detected_at').defaultNow().notNull(),
  lastRunId: integer('last_run_id').references(() => aiMonitoringRuns.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiMonitoringFindings = pgTable('ai_monitoring_findings', {
  id: serial('id').primaryKey(),
  runId: integer('run_id')
    .references(() => aiMonitoringRuns.id, { onDelete: 'cascade' })
    .notNull(),
  issueId: integer('issue_id').references(() => aiMonitoringIssues.id, { onDelete: 'set null' }),
  checkCategory: text('check_category').notNull(),
  issueType: text('issue_type').notNull(),
  severity: text('severity').notNull().default('medium'), // 'low' | 'medium' | 'high' | 'urgent'
  affectedPage: text('affected_page').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  reproductionSteps: text('reproduction_steps'),
  evidence: text('evidence'),
  proposedSolution: text('proposed_solution'),
  fingerprint: text('fingerprint').notNull(),
  actionTaken: text('action_taken').notNull().default('logged_only'), // 'ticket_created' | 'ticket_updated' | 'ticket_reopened' | 'duplicate_prevented' | 'logged_only'
  supportTicketId: integer('support_ticket_id').references(() => supportTickets.id, {
    onDelete: 'set null',
  }),
  aiGenerated: boolean('ai_generated').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – INSTITUTIONAL AI GOVERNANCE & QA SYSTEM (12 DOMAINS)
// ============================================================

export const aiGovernanceDomains = pgTable('ai_governance_domains', {
  id: serial('id').primaryKey(),
  domainKey: text('domain_key').notNull().unique(),
  domainOrder: integer('domain_order').notNull(),
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  maturityLevel: text('maturity_level').notNull().default('partially_implemented'), // 'not_implemented' | 'partially_implemented' | 'implemented' | 'verified_monitored'
  ownerName: text('owner_name'),
  ownerEmail: text('owner_email'),
  ownerRole: text('owner_role'),
  currentStateAr: text('current_state_ar').notNull(),
  gapsSummaryAr: text('gaps_summary_ar').notNull(),
  openGapsCount: integer('open_gaps_count').notNull().default(1),
  evidenceCount: integer('evidence_count').notNull().default(0),
  evidenceNotesAr: text('evidence_notes_ar'),
  latestTestStatus: text('latest_test_status').notNull().default('not_tested'), // 'not_tested' | 'passed' | 'failed'
  latestTestSummaryAr: text('latest_test_summary_ar'),
  lastTestedAt: timestamp('last_tested_at'),
  ownerSignedOff: boolean('owner_signed_off').notNull().default(false),
  signedOffByEmail: text('signed_off_by_email'),
  signedOffAt: timestamp('signed_off_at'),
  updatedByEmail: text('updated_by_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiGovernanceRoles = pgTable('ai_governance_roles', {
  id: serial('id').primaryKey(),
  roleKey: text('role_key').notNull().unique(), // 'ai_governance_officer' | 'incident_response_lead' | 'data_privacy_steward' | 'security_access_reviewer' | 'fairness_qa_lead'
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  assigneeUserId: integer('assignee_user_id').references(() => users.id, { onDelete: 'set null' }),
  assigneeName: text('assignee_name').notNull(),
  assigneeEmail: text('assignee_email').notNull(),
  responsibilitiesAr: text('responsibilities_ar').notNull(),
  escalationSlaHours: integer('escalation_sla_hours').notNull().default(24),
  isActive: boolean('is_active').notNull().default(true),
  updatedByEmail: text('updated_by_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiGovernanceProviders = pgTable('ai_governance_providers', {
  id: serial('id').primaryKey(),
  providerKey: text('provider_key').notNull().unique(), // 'gemini' | 'groq' | 'openrouter' | 'nvidia' | custom
  displayName: text('display_name').notNull(),
  modelsSummary: text('models_summary').notNull(),
  purposeAr: text('purpose_ar').notNull(),
  dataExchangedAr: text('data_exchanged_ar').notNull(),
  riskLevel: text('risk_level').notNull().default('medium'), // 'low' | 'medium' | 'high' | 'critical'
  riskNotesAr: text('risk_notes_ar'),
  approvalStatus: text('approval_status').notNull().default('conditional'), // 'pending_review' | 'approved' | 'conditional' | 'suspended' | 'rejected'
  isHalted: boolean('is_halted').notNull().default(false),
  haltReason: text('halt_reason'),
  haltedByEmail: text('halted_by_email'),
  haltedAt: timestamp('halted_at'),
  privacyPolicyUrl: text('privacy_policy_url'),
  dataRetentionSummary: text('data_retention_summary'),
  trainsOnUserData: text('trains_on_user_data').notNull().default('unknown'), // 'unknown' | 'no' | 'yes' | 'opt_out'
  serviceTermsSummary: text('service_terms_summary'),
  vendorReviewStatus: text('vendor_review_status').notNull().default('not_reviewed'), // 'not_reviewed' | 'in_review' | 'approved' | 'rejected'
  vendorReviewedByEmail: text('vendor_reviewed_by_email'),
  vendorReviewedAt: timestamp('vendor_reviewed_at'),
  updatedByEmail: text('updated_by_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiGovernancePolicies = pgTable('ai_governance_policies', {
  id: serial('id').primaryKey(),
  policyKey: text('policy_key').notNull().unique(),
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  category: text('category').notNull(), // 'data_classification' | 'safe_use' | 'retention_deletion' | 'ai_disclosure' | 'human_oversight' | 'access_revocation'
  version: text('version').notNull().default('1.0'),
  status: text('status').notNull().default('active_unverified'), // 'draft' | 'active_unverified' | 'approved'
  retentionDays: integer('retention_days'),
  dlpBlockSecrets: boolean('dlp_block_secrets').notNull().default(true),
  contentAr: text('content_ar').notNull(),
  approvedByEmail: text('approved_by_email'),
  approvedAt: timestamp('approved_at'),
  updatedByEmail: text('updated_by_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiGovernanceCompliance = pgTable('ai_governance_compliance', {
  id: serial('id').primaryKey(),
  frameworkCode: text('framework_code').notNull().unique(),
  titleAr: text('title_ar').notNull(),
  jurisdictionAr: text('jurisdiction_ar').notNull(),
  applicabilityAr: text('applicability_ar').notNull(),
  obligationsAr: text('obligations_ar').notNull(),
  legalReviewStatus: text('legal_review_status').notNull().default('not_reviewed'), // 'not_reviewed' | 'in_review' | 'documented_gap' | 'counsel_approved'
  evidenceNotesAr: text('evidence_notes_ar'),
  ownerEmail: text('owner_email'),
  reviewedByName: text('reviewed_by_name'),
  reviewedAt: timestamp('reviewed_at'),
  nextReviewDate: text('next_review_date'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiGovernanceModelTests = pgTable('ai_governance_model_tests', {
  id: serial('id').primaryKey(),
  testCode: text('test_code').notNull().unique(),
  providerKey: text('provider_key').notNull(),
  modelId: text('model_id').notNull(),
  testType: text('test_type').notNull().default('pre_release'), // 'pre_release' | 'post_update' | 'bias_fairness' | 'multilingual_parity' | 'safety_redteam'
  accuracyScore: integer('accuracy_score').notNull(),
  hallucinationScore: integer('hallucination_score').notNull(),
  biasScore: integer('bias_score').notNull(),
  safetyScore: integer('safety_score').notNull(),
  multilingualParityScore: integer('multilingual_parity_score').notNull(),
  languagesTestedJson: text('languages_tested_json').notNull().default('["ar","en"]'),
  criticalPassed: boolean('critical_passed').notNull().default(false),
  blocksApproval: boolean('blocks_approval').notNull().default(false),
  status: text('status').notNull().default('needs_review'), // 'passed' | 'failed' | 'needs_review'
  findingsSummaryAr: text('findings_summary_ar').notNull(),
  remediationPlanAr: text('remediation_plan_ar'),
  executedByEmail: text('executed_by_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiGovernanceTrainingModules = pgTable('ai_governance_training_modules', {
  id: serial('id').primaryKey(),
  moduleKey: text('module_key').notNull().unique(),
  titleAr: text('title_ar').notNull(),
  topicCategory: text('topic_category').notNull(), // 'safe_use' | 'privacy_dlp' | 'hallucination_qa' | 'security_bias'
  guideContentAr: text('guide_content_ar').notNull(),
  quizQuestionsJson: text('quiz_questions_json').notNull(),
  passingScorePercent: integer('passing_score_percent').notNull().default(80),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiGovernanceTrainingRecords = pgTable('ai_governance_training_records', {
  id: serial('id').primaryKey(),
  moduleId: integer('module_id')
    .references(() => aiGovernanceTrainingModules.id, { onDelete: 'cascade' })
    .notNull(),
  participantUserId: integer('participant_user_id').references(() => users.id, { onDelete: 'set null' }),
  participantName: text('participant_name').notNull(),
  participantEmail: text('participant_email').notNull(),
  status: text('status').notNull().default('assigned'), // 'assigned' | 'in_progress' | 'completed' | 'failed'
  quizScorePercent: integer('quiz_score_percent'),
  passed: boolean('passed').notNull().default(false),
  completedAt: timestamp('completed_at'),
  recordedByEmail: text('recorded_by_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiGovernanceIncidents = pgTable('ai_governance_incidents', {
  id: serial('id').primaryKey(),
  incidentCode: text('incident_code').notNull().unique(),
  source: text('source').notNull().default('user_report'), // 'user_report' | 'admin_created' | 'automated_dlp' | 'monitoring_agent'
  reporterUserId: integer('reporter_user_id').references(() => users.id, { onDelete: 'set null' }),
  reporterEmail: text('reporter_email'),
  category: text('category').notNull().default('harmful_output'), // 'hallucination' | 'harmful_output' | 'bias_fairness' | 'privacy_leak' | 'security_abuse' | 'other'
  severity: text('severity').notNull().default('medium'), // 'low' | 'medium' | 'high' | 'critical'
  providerKey: text('provider_key'),
  modelId: text('model_id'),
  toolSlug: text('tool_slug'),
  summaryAr: text('summary_ar').notNull(),
  status: text('status').notNull().default('open'), // 'open' | 'triaging' | 'investigating' | 'mitigated' | 'resolved' | 'closed'
  assignedToEmail: text('assigned_to_email'),
  modelHalted: boolean('model_halted').notNull().default(false),
  correctiveActionAr: text('corrective_action_ar'),
  userNotified: boolean('user_notified').notNull().default(false),
  userNotifiedAt: timestamp('user_notified_at'),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiGovernanceAccessReviews = pgTable('ai_governance_access_reviews', {
  id: serial('id').primaryKey(),
  targetUserId: integer('target_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetEmail: text('target_email').notNull(),
  roleAtReview: text('role_at_review').notNull(),
  mfaStatus: text('mfa_status').notNull().default('email_otp_available'),
  ssoStatus: text('sso_status').notNull().default('firebase_sso'),
  activeApiKeysCount: integer('active_api_keys_count').notNull().default(0),
  sharedKeyFlag: boolean('shared_key_flag').notNull().default(false),
  decision: text('decision').notNull().default('approved'), // 'approved' | 'downgraded' | 'revoked' | 'needs_mfa'
  reviewerEmail: text('reviewer_email').notNull(),
  notesAr: text('notes_ar'),
  reviewedAt: timestamp('reviewed_at').defaultNow().notNull(),
});

export const aiGovernanceAuditLogs = pgTable('ai_governance_audit_logs', {
  id: serial('id').primaryKey(),
  sequenceNumber: integer('sequence_number').notNull().unique(),
  eventCategory: text('event_category').notNull(), // 'ai_inference' | 'dlp_block' | 'incident' | 'model_halt' | 'policy_change' | 'access_revocation' | 'vendor_review' | 'maturity_update' | 'unauthorized_access' | 'training_exam'
  action: text('action').notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  providerKey: text('provider_key'),
  modelId: text('model_id'),
  toolPurpose: text('tool_purpose'),
  outcomeStatus: text('outcome_status').notNull().default('success'), // 'success' | 'blocked' | 'error' | 'mitigated'
  latencyMs: integer('latency_ms').notNull().default(0),
  dlpRedactionsCount: integer('dlp_redactions_count').notNull().default(0),
  privacyNotice: text('privacy_notice').notNull().default('no_prompt_content_stored'),
  metadataJson: text('metadata_json').notNull().default('{}'),
  prevHash: text('prev_hash').notNull(),
  entryHash: text('entry_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – INTERNATIONAL CERTIFICATIONS & COMMITMENTS REGISTRY
// ============================================================

export const internationalCertifications = pgTable('international_certifications', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  organizationName: text('organization_name').notNull().default('DABERHA AI'),
  departmentName: text('department_name'),
  certificateName: text('certificate_name').notNull(),
  certificateNameAr: text('certificate_name_ar'),
  issuingOrganization: text('issuing_organization').notNull(),
  issuingOrgKey: text('issuing_org_key').notNull().default('custom'), // 'raiuc' | 'custom'
  certificateNumber: text('certificate_number').notNull().unique(),
  issueDate: text('issue_date').notNull(), // YYYY-MM-DD
  expiryDate: text('expiry_date'), // YYYY-MM-DD (nullable for non-expiring certs)
  status: text('status').notNull().default('valid'), // 'valid' | 'expired' | 'revoked'
  verificationUrl: text('verification_url'),
  descriptionAr: text('description_ar').notNull(),
  descriptionEn: text('description_en').notNull(),
  disclaimerAr: text('disclaimer_ar'),
  disclaimerEn: text('disclaimer_en'),
  isVisible: boolean('is_visible').notNull().default(true),
  showOnAboutPage: boolean('show_on_about_page').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(1),
  pdfStorageMode: text('pdf_storage_mode').notNull().default('none'), // 'bundled_asset' | 'db_stored' | 'none'
  pdfAssetPath: text('pdf_asset_path'),
  pdfOriginalFilename: text('pdf_original_filename'),
  pdfMimeType: text('pdf_mime_type').default('application/pdf'),
  pdfSizeBytes: integer('pdf_size_bytes'),
  pdfSha256: text('pdf_sha256'),
  pdfBase64: text('pdf_base64'),
  createdByEmail: text('created_by_email'),
  updatedByEmail: text('updated_by_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA AI – SMART WALLET 2.0 (FINANCIAL LEDGER & GIFT CARDS)
// ============================================================

export const userWallets = pgTable('user_wallets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  balanceUsdCents: integer('balance_usd_cents').notNull().default(0),
  totalDepositedUsdCents: integer('total_deposited_usd_cents').notNull().default(0),
  totalSpentUsdCents: integer('total_spent_usd_cents').notNull().default(0),
  totalRewardsUsdCents: integer('total_rewards_usd_cents').notNull().default(0),
  totalGiftCardsUsdCents: integer('total_gift_cards_usd_cents').notNull().default(0),
  preferredCurrency: text('preferred_currency').notNull().default('USD'),
  detectedCountryCode: text('detected_country_code'),
  isFrozen: boolean('is_frozen').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const walletLedger = pgTable('wallet_ledger', {
  id: serial('id').primaryKey(),
  txReference: text('tx_reference').notNull().unique(),
  idempotencyKey: text('idempotency_key').unique(),
  walletId: integer('wallet_id')
    .references(() => userWallets.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  txType: text('tx_type').notNull(), // 'deposit' | 'gift_card' | 'promo_gift' | 'reward' | 'subscription_purchase' | 'admin_credit' | 'admin_debit' | 'reversal'
  direction: text('direction').notNull(), // 'credit' | 'debit'
  amountUsdCents: integer('amount_usd_cents').notNull(),
  originalAmount: text('original_amount').notNull(),
  originalCurrency: text('original_currency').notNull().default('USD'),
  exchangeRateUsed: text('exchange_rate_used').notNull().default('1.000000'),
  balanceBeforeUsdCents: integer('balance_before_usd_cents').notNull(),
  balanceAfterUsdCents: integer('balance_after_usd_cents').notNull(),
  status: text('status').notNull().default('completed'), // 'completed' | 'reversed'
  source: text('source').notNull(), // 'tiktok_deposit' | 'gift_card' | 'promo_card' | 'reward_campaign' | 'referral_reward' | 'subscription_checkout' | 'admin_adjustment' | 'ledger_reversal'
  relatedEntityType: text('related_entity_type'),
  relatedEntityId: text('related_entity_id'),
  reversalOfLedgerId: integer('reversal_of_ledger_id'),
  adminActorId: integer('admin_actor_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  adminActorEmail: text('admin_actor_email'),
  descriptionAr: text('description_ar').notNull(),
  descriptionEn: text('description_en').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const walletDepositRequests = pgTable('wallet_deposit_requests', {
  id: serial('id').primaryKey(),
  referenceCode: text('reference_code').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  requestedAmount: text('requested_amount').notNull(),
  currency: text('currency').notNull().default('USD'),
  exchangeRateSnapshot: text('exchange_rate_snapshot').notNull().default('1.000000'),
  amountUsdCents: integer('amount_usd_cents').notNull(),
  tiktokHandle: text('tiktok_handle').notNull().default('@Daberha.AI'),
  tiktokProfileUrl: text('tiktok_profile_url').notNull().default('https://www.tiktok.com/@Daberha.AI'),
  status: text('status').notNull().default('pending'), // 'pending' | 'proof_submitted' | 'approved' | 'rejected' | 'cancelled'
  proofReference: text('proof_reference'),
  proofNote: text('proof_note'),
  proofImageDataUrl: text('proof_image_data_url'),
  proofSubmittedAt: timestamp('proof_submitted_at'),
  reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewedByAdminEmail: text('reviewed_by_admin_email'),
  reviewedAt: timestamp('reviewed_at'),
  rejectionReason: text('rejection_reason'),
  approvedLedgerId: integer('approved_ledger_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const walletGiftCards = pgTable('wallet_gift_cards', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  batchCode: text('batch_code'),
  cardCategory: text('card_category').notNull().default('gift'), // 'gift' | 'promo'
  rewardType: text('reward_type').notNull().default('balance'), // 'balance' | 'subscription'
  valueAmount: text('value_amount').notNull().default('0'),
  currency: text('currency').notNull().default('USD'),
  valueUsdCents: integer('value_usd_cents').notNull().default(0),
  subscriptionTier: text('subscription_tier'), // 'basic' | 'pro' | 'ultra'
  subscriptionDurationDays: integer('subscription_duration_days'),
  maxRedemptions: integer('max_redemptions').notNull().default(1),
  redeemedCount: integer('redeemed_count').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at'),
  campaignLabel: text('campaign_label'),
  createdByAdminId: integer('created_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdByAdminEmail: text('created_by_admin_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const walletGiftCardRedemptions = pgTable(
  'wallet_gift_card_redemptions',
  {
    id: serial('id').primaryKey(),
    giftCardId: integer('gift_card_id')
      .references(() => walletGiftCards.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    codeSnapshot: text('code_snapshot').notNull(),
    rewardType: text('reward_type').notNull(), // 'balance' | 'subscription'
    creditedUsdCents: integer('credited_usd_cents').notNull().default(0),
    originalAmount: text('original_amount').notNull(),
    originalCurrency: text('original_currency').notNull().default('USD'),
    exchangeRateUsed: text('exchange_rate_used').notNull().default('1.000000'),
    subscriptionTierGranted: text('subscription_tier_granted'),
    subscriptionDaysGranted: integer('subscription_days_granted'),
    ledgerId: integer('ledger_id'),
    redeemedAt: timestamp('redeemed_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('wallet_gift_card_redemptions_card_user_idx').on(table.giftCardId, table.userId),
  ]
);

export const walletRewardCampaigns = pgTable('wallet_reward_campaigns', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  titleAr: text('title_ar').notNull(),
  titleEn: text('title_en').notNull(),
  descriptionAr: text('description_ar').notNull(),
  descriptionEn: text('description_en').notNull(),
  category: text('category').notNull().default('contest'), // 'contest' | 'task' | 'promo_campaign' | 'referral'
  rewardAmount: text('reward_amount').notNull(),
  currency: text('currency').notNull().default('USD'),
  rewardUsdCents: integer('reward_usd_cents').notNull(),
  maxTotalClaims: integer('max_total_claims').notNull().default(100),
  claimedCount: integer('claimed_count').notNull().default(0),
  maxPerUser: integer('max_per_user').notNull().default(1),
  requiresApproval: boolean('requires_approval').notNull().default(true),
  minAccountAgeHours: integer('min_account_age_hours').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at'),
  createdByAdminId: integer('created_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdByAdminEmail: text('created_by_admin_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const walletRewardClaims = pgTable('wallet_reward_claims', {
  id: serial('id').primaryKey(),
  campaignId: integer('campaign_id')
    .references(() => walletRewardCampaigns.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  referralInviteeEmail: text('referral_invitee_email'),
  proofNote: text('proof_note'),
  status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  creditedUsdCents: integer('credited_usd_cents').notNull().default(0),
  ledgerId: integer('ledger_id'),
  reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewedByAdminEmail: text('reviewed_by_admin_email'),
  rejectionReason: text('rejection_reason'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const walletExchangeRates = pgTable('wallet_exchange_rates', {
  id: serial('id').primaryKey(),
  currencyCode: text('currency_code').notNull().unique(),
  currencyNameAr: text('currency_name_ar').notNull(),
  currencyNameEn: text('currency_name_en').notNull(),
  symbol: text('symbol').notNull(),
  countryCodesJson: text('country_codes_json').notNull().default('[]'),
  ratePerUsd: text('rate_per_usd').notNull(),
  decimals: integer('decimals').notNull().default(2),
  isEnabled: boolean('is_enabled').notNull().default(true),
  isManualOverride: boolean('is_manual_override').notNull().default(false),
  source: text('source').notNull().default('default_baseline'), // 'open_er_api' | 'admin_manual' | 'default_baseline'
  updatedByAdminEmail: text('updated_by_admin_email'),
  lastSyncedAt: timestamp('last_synced_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA DAILY STREAK REWARDS (SERVER-VERIFIED STREAK & MANUAL APPROVAL)
// ============================================================

export const dailyStreakConfigs = pgTable('daily_streak_configs', {
  id: serial('id').primaryKey(),
  configKey: text('config_key').notNull().unique().default('default'),
  isEnabled: boolean('is_enabled').notNull().default(true),
  requiredDays: integer('required_days').notNull().default(7),
  rewardAmount: text('reward_amount').notNull().default('5.00'),
  rewardCurrency: text('reward_currency').notNull().default('USD'),
  giftCodeExpiryDays: integer('gift_code_expiry_days').notNull().default(30),
  serverTimezone: text('server_timezone').notNull().default('Asia/Baghdad'),
  tiktokHandle: text('tiktok_handle').notNull().default('@Daberha.AI'),
  tiktokProfileUrl: text('tiktok_profile_url').notNull().default('https://www.tiktok.com/@Daberha.AI'),
  updatedByAdminId: integer('updated_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedByAdminEmail: text('updated_by_admin_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userDailyStreaks = pgTable('user_daily_streaks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  currentStreak: integer('current_streak').notNull().default(0),
  longestStreak: integer('longest_streak').notNull().default(0),
  totalLoginDays: integer('total_login_days').notNull().default(0),
  streakCycleId: integer('streak_cycle_id').notNull().default(1),
  cycleStartDay: text('cycle_start_day'), // YYYY-MM-DD in authoritative server timezone
  lastLoginDay: text('last_login_day'), // YYYY-MM-DD in authoritative server timezone
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userDailyLoginDays = pgTable(
  'user_daily_login_days',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    loginDay: text('login_day').notNull(), // YYYY-MM-DD in authoritative server timezone
    timezoneUsed: text('timezone_used').notNull().default('Asia/Baghdad'),
    streakCountOnDay: integer('streak_count_on_day').notNull().default(1),
    streakCycleId: integer('streak_cycle_id').notNull().default(1),
    source: text('source').notNull().default('server_session'), // 'login' | 'otp_verify' | 'server_session'
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_daily_login_days_user_day_idx').on(table.userId, table.loginDay),
  ]
);

export const dailyStreakRewardRequests = pgTable(
  'daily_streak_reward_requests',
  {
    id: serial('id').primaryKey(),
    referenceId: text('reference_id').notNull().unique(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    streakCycleId: integer('streak_cycle_id').notNull(),
    streakDaysAchieved: integer('streak_days_achieved').notNull(),
    requiredDaysSnapshot: integer('required_days_snapshot').notNull(),
    cycleStartDay: text('cycle_start_day').notNull(),
    qualifiedDay: text('qualified_day').notNull(),
    rewardAmount: text('reward_amount').notNull(),
    rewardCurrency: text('reward_currency').notNull().default('USD'),
    rewardUsdCents: integer('reward_usd_cents').notNull(),
    giftCodeExpiryDaysSnapshot: integer('gift_code_expiry_days_snapshot').notNull().default(30),
    status: text('status').notNull().default('pending_admin_review'), // 'pending_admin_review' | 'approved' | 'rejected' | 'gift_code_issued' | 'redeemed'
    reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedByAdminEmail: text('reviewed_by_admin_email'),
    reviewedAt: timestamp('reviewed_at'),
    adminNote: text('admin_note'),
    rejectionReason: text('rejection_reason'),
    giftCardId: integer('gift_card_id')
      .references(() => walletGiftCards.id, { onDelete: 'set null' })
      .unique(),
    giftCodeIssuedByAdminId: integer('gift_code_issued_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    giftCodeIssuedByAdminEmail: text('gift_code_issued_by_admin_email'),
    giftCodeIssuedAt: timestamp('gift_code_issued_at'),
    redeemedAt: timestamp('redeemed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('daily_streak_reward_requests_user_cycle_idx').on(table.userId, table.streakCycleId),
  ]
);

export const dailyStreakAuditLogs = pgTable('daily_streak_audit_logs', {
  id: serial('id').primaryKey(),
  eventType: text('event_type').notNull(), // 'CONFIG_UPDATED' | 'STREAK_CLAIMED' | 'REQUEST_APPROVED' | 'REQUEST_REJECTED' | 'GIFT_CARD_ISSUED' | 'GIFT_CARD_REDEEMED' | 'HISTORY_EXPORTED'
  requestId: integer('request_id').references(() => dailyStreakRewardRequests.id, {
    onDelete: 'set null',
  }),
  targetUserId: integer('target_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  actorUserId: integer('actor_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  actorEmail: text('actor_email'),
  actorRole: text('actor_role').notNull().default('system'), // 'admin' | 'user' | 'system'
  ipAddress: text('ip_address'),
  summary: text('summary').notNull(),
  metadataJson: text('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// DABERHA COUPONS — Discount Codes, Redemptions & Audit Logs
// ============================================================

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  discountType: text('discount_type').notNull().default('percentage'), // 'percentage' | 'fixed'
  discountValue: text('discount_value').notNull(),
  discountCurrency: text('discount_currency').notNull().default('USD'),
  applicablePlansJson: text('applicable_plans_json').notNull().default('["all"]'),
  startsAt: timestamp('starts_at'),
  expiresAt: timestamp('expires_at'),
  maxTotalUses: integer('max_total_uses'),
  usedCount: integer('used_count').notNull().default(0),
  maxUsesPerUser: integer('max_uses_per_user').notNull().default(1),
  singleUse: boolean('single_use').notNull().default(false),
  scope: text('scope').notNull().default('public'), // 'public' | 'user'
  assignedUserId: integer('assigned_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  assignedUserEmail: text('assigned_user_email'),
  minPurchaseUsdCents: integer('min_purchase_usd_cents').notNull().default(0),
  minPurchaseDisplayAmount: text('min_purchase_display_amount').notNull().default('0'),
  minPurchaseCurrency: text('min_purchase_currency').notNull().default('USD'),
  isActive: boolean('is_active').notNull().default(true),
  stackableWithOtherOffers: boolean('stackable_with_other_offers').notNull().default(false),
  isDeleted: boolean('is_deleted').notNull().default(false),
  deletedAt: timestamp('deleted_at'),
  createdByAdminId: integer('created_by_admin_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdByAdminEmail: text('created_by_admin_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const couponRedemptions = pgTable('coupon_redemptions', {
  id: serial('id').primaryKey(),
  couponId: integer('coupon_id')
    .references(() => coupons.id, { onDelete: 'restrict' })
    .notNull(),
  couponCodeSnapshot: text('coupon_code_snapshot').notNull(),
  couponNameSnapshot: text('coupon_name_snapshot').notNull().default(''),
  discountTypeSnapshot: text('discount_type_snapshot').notNull().default('percentage'),
  discountValueSnapshot: text('discount_value_snapshot').notNull().default('0'),
  discountCurrencySnapshot: text('discount_currency_snapshot').notNull().default('USD'),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  userNameSnapshot: text('user_name_snapshot').notNull(),
  userEmailSnapshot: text('user_email_snapshot').notNull(),
  tierKey: text('tier_key').notNull(), // 'basic' | 'pro' | 'ultra'
  planNameSnapshot: text('plan_name_snapshot').notNull(),
  durationPreset: text('duration_preset').notNull().default('1m'), // '1m' | '3m' | '6m' | '1y'
  originalUsdCents: integer('original_usd_cents').notNull(),
  discountUsdCents: integer('discount_usd_cents').notNull(),
  finalUsdCents: integer('final_usd_cents').notNull(),
  displayCurrency: text('display_currency').notNull().default('USD'),
  originalDisplayAmount: text('original_display_amount').notNull(),
  discountDisplayAmount: text('discount_display_amount').notNull(),
  finalDisplayAmount: text('final_display_amount').notNull(),
  status: text('status').notNull().default('succeeded'), // 'succeeded' | 'failed' | 'reversed'
  paymentReference: text('payment_reference').notNull(),
  idempotencyKey: text('idempotency_key').unique(),
  walletLedgerId: integer('wallet_ledger_id').references(() => walletLedger.id, {
    onDelete: 'set null',
  }),
  subscriptionId: integer('subscription_id').references(() => userSubscriptions.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const couponAuditLogs = pgTable('coupon_audit_logs', {
  id: serial('id').primaryKey(),
  couponId: integer('coupon_id').references(() => coupons.id, { onDelete: 'set null' }),
  couponCode: text('coupon_code'),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  actorRole: text('actor_role').notNull().default('system'), // 'admin' | 'user' | 'system'
  action: text('action').notNull(), // 'created' | 'updated' | 'enabled' | 'disabled' | 'soft_deleted' | 'redeemed' | 'rejected' | 'exported_csv'
  summary: text('summary').notNull(),
  detailsJson: text('details_json'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ many, one }) => ({
  sessions: many(sessions),
  conversations: many(conversations),
  projects: many(projects),
  pmProjects: many(pmProjects),
  supportTickets: many(supportTickets),
  supportNotifications: many(supportNotifications),
  images: many(generatedImages),
  files: many(uploadedFiles),
  payments: many(payments),
  usageLogs: many(usageLogs),
  settings: one(userSettings, {
    fields: [users.id],
    references: [userSettings.userId],
  }),
}));

export const supportTicketsRelations = relations(supportTickets, ({ one, many }) => ({
  user: one(users, {
    fields: [supportTickets.userId],
    references: [users.id],
  }),
  messages: many(supportMessages),
  internalNotes: many(supportInternalNotes),
  notifications: many(supportNotifications),
}));

export const supportMessagesRelations = relations(supportMessages, ({ one }) => ({
  ticket: one(supportTickets, {
    fields: [supportMessages.ticketId],
    references: [supportTickets.id],
  }),
  sender: one(users, {
    fields: [supportMessages.senderId],
    references: [users.id],
  }),
}));

export const supportInternalNotesRelations = relations(supportInternalNotes, ({ one }) => ({
  ticket: one(supportTickets, {
    fields: [supportInternalNotes.ticketId],
    references: [supportTickets.id],
  }),
  admin: one(users, {
    fields: [supportInternalNotes.adminId],
    references: [users.id],
  }),
}));

export const supportNotificationsRelations = relations(supportNotifications, ({ one }) => ({
  recipient: one(users, {
    fields: [supportNotifications.recipientId],
    references: [users.id],
  }),
  ticket: one(supportTickets, {
    fields: [supportNotifications.ticketId],
    references: [supportTickets.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user: one(users, {
    fields: [conversations.userId],
    references: [users.id],
  }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

