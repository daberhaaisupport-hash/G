/**
 * DABERHA AI API GATEWAY v1 (OpenAI-Compatible Free Developer API)
 *
 * Mounted at /api/v1:
 * - POST /api/v1/chat/completions  (non-streaming & SSE streaming, verified $0 free models only)
 * - GET  /api/v1/models            (OpenAI-compatible list of available verified free models)
 * - GET  /api/v1/usage             (account shared daily quota & current key metadata)
 */

import express from 'express';
import {
  buildOpenAiChatCompletionResponse,
  buildOpenAiErrorPayload,
  buildOpenAiSseChunk,
  estimateTextTokens,
  maskApiKey,
  resolveGatewayCorsOrigin,
  validateChatCompletionRequest,
} from '../../utils/apiCenterLogic.ts';
import {
  authenticateApiKeyBearer,
  checkAccountAndKeyRpm,
  checkIpGatewayRateLimit,
  executeApiGatewayText,
  generateGatewayRequestId,
  getAvailableApiModels,
  openApiGatewayStream,
  recordApiGatewayLog,
  refundReservedQuotaSlot,
  reserveDailyQuotaAtomically,
  resolveGatewayModelTarget,
} from '../apiCenterService.ts';
import {
  evaluateModelAccess,
  SUBSCRIPTION_EXPIRED_MESSAGE_AR,
} from '../../utils/modelAccessPolicy.ts';
import { getCentralModelPermissionsConfig } from '../modelAccessService.ts';
import { getClientIp } from '../security.ts';

export const apiGatewayRouter = express.Router();

// 1. Token-only CORS & Preflight MUST execute BEFORE JSON body parsing
// Strictly NO cookies / Access-Control-Allow-Credentials (Bearer API Key only)
apiGatewayRouter.use((req, res, next) => {
  const { allowOrigin, varyOrigin } = resolveGatewayCorsOrigin(
    req.headers.origin,
    process.env.API_ALLOWED_ORIGINS
  );
  if (allowOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowOrigin);
  }
  res.setHeader(
    'Vary',
    varyOrigin
      ? 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'
      : 'Access-Control-Request-Method, Access-Control-Request-Headers'
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-Request-Id, X-Daberha-Model, X-Daberha-Provider, X-Daberha-Latency-Ms, X-RateLimit-Limit-Daily, X-RateLimit-Remaining-Daily, X-RateLimit-Reset, Retry-After'
  );
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

// 2. Dedicated tight JSON body size cap for external API calls (256 KB)
apiGatewayRouter.use(express.json({ limit: '256kb' }));

// Malformed JSON or oversized payload error handler (OpenAI-compatible error shape)
apiGatewayRouter.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err && typeof err === 'object') {
      const status = (err as { status?: number; statusCode?: number }).status ||
        (err as { statusCode?: number }).statusCode;
      if (status === 413) {
        return res.status(413).json(
          buildOpenAiErrorPayload({
            message: 'Request payload exceeds the 256KB maximum allowed size.',
            type: 'invalid_request_error',
            code: 'payload_too_large',
          })
        );
      }
      if (status === 400) {
        return res.status(400).json(
          buildOpenAiErrorPayload({
            message: 'Malformed JSON body in request.',
            type: 'invalid_request_error',
            code: 'invalid_json',
          })
        );
      }
    }
    return next(err);
  }
);

function setQuotaHeaders(
  res: express.Response,
  quota: { limit: number; remaining: number; resetAtIso: string }
): void {
  res.setHeader('X-RateLimit-Limit-Daily', String(quota.limit));
  res.setHeader('X-RateLimit-Remaining-Daily', String(quota.remaining));
  res.setHeader('X-RateLimit-Reset', quota.resetAtIso);
}

/**
 * GET /api/v1/models
 * Lists verified free models available via DABERHA AI API Gateway.
 */
apiGatewayRouter.get('/models', async (req, res) => {
  const ip = getClientIp(req);
  const ipCheck = checkIpGatewayRateLimit(ip);
  if (!ipCheck.allowed) {
    res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
    return res.status(429).json(
      buildOpenAiErrorPayload({
        message: `Rate limit exceeded. Retry after ${ipCheck.retryAfterSec} seconds.`,
        type: 'rate_limit_error',
        code: 'rate_limit_exceeded',
      })
    );
  }

  try {
    const models = await getAvailableApiModels(false);
    const createdUnix = Math.floor(Date.now() / 1000);
    return res.json({
      object: 'list',
      data: models.map((m) => ({
        id: m.id,
        object: 'model',
        created: createdUnix,
        owned_by: 'daberha-ai',
        display_name: m.displayName,
        provider: m.provider,
        available: m.available,
        free_verified: m.isFreeVerified,
        cost_usd: 0,
        live_model_count: m.liveModelCount,
        description_en: m.descriptionEn,
        description_ar: m.descriptionAr,
      })),
    });
  } catch {
    return res.status(500).json(
      buildOpenAiErrorPayload({
        message: 'Failed to load available models catalog.',
        type: 'server_error',
        code: 'internal_error',
      })
    );
  }
});

/**
 * GET /api/v1/usage
 * Returns the authenticated account's current plan, shared daily quota, and key metadata.
 */
apiGatewayRouter.get('/usage', async (req, res) => {
  const ip = getClientIp(req);
  const ipCheck = checkIpGatewayRateLimit(ip);
  if (!ipCheck.allowed) {
    res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
    return res.status(429).json(
      buildOpenAiErrorPayload({
        message: `Rate limit exceeded. Retry after ${ipCheck.retryAfterSec} seconds.`,
        type: 'rate_limit_error',
        code: 'rate_limit_exceeded',
      })
    );
  }

  const auth = await authenticateApiKeyBearer({
    authorizationHeader: req.headers.authorization,
    clientIp: ip,
  });
  if (!auth.ok) {
    if (auth.retryAfterSec) res.setHeader('Retry-After', String(auth.retryAfterSec));
    return res.status(auth.httpStatus).json(
      buildOpenAiErrorPayload({
        message: auth.message,
        type: auth.errorType,
        code: auth.errorCode,
      })
    );
  }

  setQuotaHeaders(res, auth.entitlement.dailyQuota);

  return res.json({
    object: 'daberha.usage',
    plan: {
      tier: auth.entitlement.apiPlanTier,
      name_en: auth.entitlement.planLimit.displayNameEn,
      name_ar: auth.entitlement.planLimit.displayNameAr,
      max_keys: auth.entitlement.planLimit.maxKeys,
      active_keys: auth.entitlement.activeKeysCount,
      rpm_limit: auth.entitlement.effectiveRpmLimit,
      subscription_status: auth.entitlement.subscriptionStatus,
      expires_at: auth.entitlement.subscriptionExpiresAt,
      is_expired: auth.entitlement.subscriptionStatus === 'expired',
    },
    daily_quota: {
      timezone: 'Asia/Baghdad',
      date: auth.entitlement.dailyQuota.dateBaghdad,
      used: auth.entitlement.dailyQuota.used,
      limit: auth.entitlement.dailyQuota.limit,
      remaining: auth.entitlement.dailyQuota.remaining,
      percent_used: auth.entitlement.dailyQuota.percentUsed,
      reset_at: auth.entitlement.dailyQuota.resetAtIso,
      shared_across_all_keys: true,
    },
    current_key: {
      id: auth.apiKey.id,
      name: auth.apiKey.name,
      masked_key: maskApiKey(auth.apiKey.keyPrefix, auth.apiKey.keyLast4),
      status: auth.apiKey.status,
      total_requests: auth.apiKey.totalRequests,
      last_used_at: auth.apiKey.lastUsedAt ? auth.apiKey.lastUsedAt.toISOString() : null,
    },
  });
});

/**
 * POST /api/v1/chat/completions
 * Unified OpenAI-compatible endpoint backed strictly by verified $0 free engines.
 */
apiGatewayRouter.post('/chat/completions', async (req, res) => {
  const startedAt = Date.now();
  const requestId = generateGatewayRequestId();
  res.setHeader('X-Request-Id', requestId);

  const clientIp = getClientIp(req);

  // 1. Per-IP Rate Limit
  const ipLimit = checkIpGatewayRateLimit(clientIp);
  if (!ipLimit.allowed) {
    res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
    return res.status(429).json(
      buildOpenAiErrorPayload({
        message: `IP rate limit exceeded. Please retry after ${ipLimit.retryAfterSec} seconds.`,
        type: 'rate_limit_error',
        code: 'ip_rate_limit_exceeded',
      })
    );
  }

  // 2. Bearer API Key Auth (failures NEVER count against daily quota)
  const auth = await authenticateApiKeyBearer({
    authorizationHeader: req.headers.authorization,
    clientIp,
  });
  if (!auth.ok) {
    if (auth.retryAfterSec) res.setHeader('Retry-After', String(auth.retryAfterSec));
    return res.status(auth.httpStatus).json(
      buildOpenAiErrorPayload({
        message: auth.message,
        type: auth.errorType,
        code: auth.errorCode,
      })
    );
  }

  // 3. Per-Account & Per-Key RPM Rate Limit
  const rpmCheck = checkAccountAndKeyRpm({
    userId: auth.user.id,
    apiKeyId: auth.apiKey.id,
    rpmLimit: auth.entitlement.effectiveRpmLimit,
  });
  if (!rpmCheck.allowed) {
    setQuotaHeaders(res, auth.entitlement.dailyQuota);
    res.setHeader('Retry-After', String(rpmCheck.retryAfterSec));
    return res.status(429).json(
      buildOpenAiErrorPayload({
        message: `Requests-per-minute limit exceeded (${auth.entitlement.effectiveRpmLimit} req/min). Retry after ${rpmCheck.retryAfterSec} seconds.`,
        type: 'rate_limit_error',
        code: 'rpm_limit_exceeded',
      })
    );
  }

  // 4. Strict Input Validation (invalid payloads NEVER consume daily quota)
  const validated = validateChatCompletionRequest(req.body);
  if (!validated.ok) {
    setQuotaHeaders(res, auth.entitlement.dailyQuota);
    return res.status(400).json(
      buildOpenAiErrorPayload({
        message: validated.message,
        type: 'invalid_request_error',
        code: validated.code,
        param: validated.param ?? null,
      })
    );
  }

  // 4b. Pre-check model policy (paid / unknown / disabled models NEVER consume daily quota)
  const modelPrecheck = await resolveGatewayModelTarget(validated.data.model);
  if (!modelPrecheck.ok) {
    setQuotaHeaders(res, auth.entitlement.dailyQuota);
    return res.status(modelPrecheck.httpStatus).json(
      buildOpenAiErrorPayload({
        message: modelPrecheck.message,
        type: modelPrecheck.errorType,
        code: modelPrecheck.errorCode,
      })
    );
  }

  // 4c. Central AI Model Permissions check for API key owner's effective plan (includes auto-downgraded expired plans!)
  const centralConfig = await getCentralModelPermissionsConfig();
  const apiSlugForPolicy =
    validated.data.model.trim().toLowerCase() === 'auto'
      ? 'api:daberha-auto'
      : `api:${modelPrecheck.target.backingEngine === 'auto' ? 'daberha-auto' : `daberha-${modelPrecheck.target.backingEngine}-free`}`;
  const centralCheck = evaluateModelAccess({
    config: centralConfig,
    modelId: apiSlugForPolicy,
    effectiveTier: auth.entitlement.apiPlanTier,
    providerAvailable: true,
  });
  if (!centralCheck.allowed) {
    setQuotaHeaders(res, auth.entitlement.dailyQuota);
    const expiredSuffix =
      auth.entitlement.subscriptionStatus === 'expired' ? ` ${SUBSCRIPTION_EXPIRED_MESSAGE_AR}` : '';
    return res.status(centralCheck.httpStatus).json(
      buildOpenAiErrorPayload({
        message: `${centralCheck.messageAr}${expiredSuffix}`,
        type: centralCheck.httpStatus === 503 ? 'service_unavailable_error' : 'permission_error',
        code: centralCheck.reasonCode,
      })
    );
  }

  // 5. Transactional Row-Locked Shared Account Daily Quota Reservation
  const reservation = await reserveDailyQuotaAtomically({
    userId: auth.user.id,
    dailyLimit: auth.entitlement.planLimit.dailyRequestLimit,
  });

  setQuotaHeaders(res, reservation);

  if (!reservation.allowed) {
    const retrySec = Math.max(
      1,
      Math.ceil((Date.parse(reservation.resetAtIso) - Date.now()) / 1000)
    );
    res.setHeader('Retry-After', String(retrySec));
    return res.status(429).json(
      buildOpenAiErrorPayload({
        message: `Daily API quota exceeded (${reservation.used}/${reservation.limit} shared across your ${auth.entitlement.planLimit.displayNameEn} account). Resets at ${reservation.resetAtIso} (Asia/Baghdad midnight).`,
        type: 'rate_limit_error',
        code: 'daily_quota_exceeded',
      })
    );
  }

  const promptTokensEst = estimateTextTokens(
    validated.data.messages.map((m) => m.content).join('\n')
  );

  // 6. Timeout + Client-Disconnect Cancellation Controller
  const abortController = new AbortController();
  const timeoutMs = validated.data.stream ? 90_000 : 45_000;
  const timeoutHandle = setTimeout(() => {
    abortController.abort();
  }, timeoutMs);

  let clientDisconnected = false;
  req.on('close', () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      abortController.abort();
    }
  });

  try {
    // 7A. STREAMING MODE (SSE OpenAI-compatible)
    if (validated.data.stream) {
      const streamResult = await openApiGatewayStream({
        request: validated.data,
        signal: abortController.signal,
      });

      if (!streamResult.ok) {
        clearTimeout(timeoutHandle);
        if (streamResult.httpStatus === 503 || streamResult.httpStatus === 504) {
          await refundReservedQuotaSlot(auth.user.id, reservation.dateBaghdad);
        }
        const latencyMs = Date.now() - startedAt;
        await recordApiGatewayLog({
          requestId,
          userId: auth.user.id,
          apiKeyId: auth.apiKey.id,
          dateBaghdad: reservation.dateBaghdad,
          endpoint: '/api/v1/chat/completions',
          requestedModel: validated.data.model,
          resolvedModel: null,
          provider: null,
          isStream: true,
          httpStatus: streamResult.httpStatus,
          success: false,
          errorCode: streamResult.errorCode,
          latencyMs,
          promptTokensEst,
          completionTokensEst: 0,
          clientIp,
        });
        return res.status(streamResult.httpStatus).json(
          buildOpenAiErrorPayload({
            message: streamResult.message,
            type: streamResult.errorType,
            code: streamResult.errorCode,
          })
        );
      }

      const createdUnix = Math.floor(Date.now() / 1000);
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Daberha-Model', streamResult.actualModelId);
      res.setHeader('X-Daberha-Provider', streamResult.backingProvider);
      res.flushHeaders?.();

      // Emit initial role delta chunk
      res.write(
        buildOpenAiSseChunk({
          requestId,
          model: streamResult.actualModelId,
          createdUnix,
          delta: { role: 'assistant' },
          finishReason: null,
        })
      );

      let collectedChars = 0;
      let streamFailed = false;
      try {
        for await (const chunk of streamResult.stream) {
          if (abortController.signal.aborted || clientDisconnected || res.writableEnded) {
            break;
          }
          if (chunk.text) {
            collectedChars += chunk.text.length;
            res.write(
              buildOpenAiSseChunk({
                requestId,
                model: streamResult.actualModelId,
                createdUnix,
                delta: { content: chunk.text },
                finishReason: null,
              })
            );
          }
        }
      } catch {
        streamFailed = true;
      }

      clearTimeout(timeoutHandle);
      const latencyMs = Date.now() - startedAt;
      const completionTokensEst = Math.max(1, Math.ceil(collectedChars / 3.5));

      if (!res.writableEnded) {
        res.write(
          buildOpenAiSseChunk({
            requestId,
            model: streamResult.actualModelId,
            createdUnix,
            delta: {},
            finishReason: 'stop',
            daberhaMeta: {
              requested_model: validated.data.model,
              actual_model: streamResult.actualModelId,
              provider: streamResult.backingProvider,
              latency_ms: latencyMs,
              cost_usd: 0,
              free_tier_verified: true,
            },
          })
        );
        res.write('data: [DONE]\n\n');
        res.end();
      }

      await recordApiGatewayLog({
        requestId,
        userId: auth.user.id,
        apiKeyId: auth.apiKey.id,
        dateBaghdad: reservation.dateBaghdad,
        endpoint: '/api/v1/chat/completions',
        requestedModel: validated.data.model,
        resolvedModel: streamResult.actualModelId,
        provider: streamResult.backingProvider,
        isStream: true,
        httpStatus: 200,
        success: !streamFailed && collectedChars > 0,
        errorCode: streamFailed ? 'stream_interrupted' : null,
        latencyMs,
        promptTokensEst,
        completionTokensEst: collectedChars > 0 ? completionTokensEst : 0,
        clientIp,
      });
      return;
    }

    // 7B. NON-STREAMING MODE (JSON OpenAI-compatible)
    const textResult = await executeApiGatewayText({
      request: validated.data,
      signal: abortController.signal,
    });
    clearTimeout(timeoutHandle);
    const latencyMs = Date.now() - startedAt;

    if (!textResult.ok) {
      if (textResult.httpStatus === 503 || textResult.httpStatus === 504) {
        await refundReservedQuotaSlot(auth.user.id, reservation.dateBaghdad);
      }
      await recordApiGatewayLog({
        requestId,
        userId: auth.user.id,
        apiKeyId: auth.apiKey.id,
        dateBaghdad: reservation.dateBaghdad,
        endpoint: '/api/v1/chat/completions',
        requestedModel: validated.data.model,
        resolvedModel: null,
        provider: null,
        isStream: false,
        httpStatus: textResult.httpStatus,
        success: false,
        errorCode: textResult.errorCode,
        latencyMs,
        promptTokensEst,
        completionTokensEst: 0,
        clientIp,
      });
      return res.status(textResult.httpStatus).json(
        buildOpenAiErrorPayload({
          message: textResult.message,
          type: textResult.errorType,
          code: textResult.errorCode,
        })
      );
    }

    const completionTokensEst = estimateTextTokens(textResult.text);
    res.setHeader('X-Daberha-Model', textResult.actualModelId);
    res.setHeader('X-Daberha-Provider', textResult.backingProvider);
    res.setHeader('X-Daberha-Latency-Ms', String(latencyMs));

    await recordApiGatewayLog({
      requestId,
      userId: auth.user.id,
      apiKeyId: auth.apiKey.id,
      dateBaghdad: reservation.dateBaghdad,
      endpoint: '/api/v1/chat/completions',
      requestedModel: validated.data.model,
      resolvedModel: textResult.actualModelId,
      provider: textResult.backingProvider,
      isStream: false,
      httpStatus: 200,
      success: true,
      errorCode: null,
      latencyMs,
      promptTokensEst,
      completionTokensEst,
      clientIp,
    });

    return res.status(200).json(
      buildOpenAiChatCompletionResponse({
        requestId,
        model: textResult.actualModelId,
        requestedModel: validated.data.model,
        provider: textResult.backingProvider,
        content: textResult.text,
        promptTokens: promptTokensEst,
        completionTokens: completionTokensEst,
        latencyMs,
      })
    );
  } catch {
    clearTimeout(timeoutHandle);
    await refundReservedQuotaSlot(auth.user.id, reservation.dateBaghdad);
    if (!res.headersSent) {
      return res.status(500).json(
        buildOpenAiErrorPayload({
          message: 'Unexpected internal error while processing API request.',
          type: 'server_error',
          code: 'internal_error',
        })
      );
    }
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// Dedicated OpenAI-formatted JSON 404 fallback for unknown /api/v1/* paths
apiGatewayRouter.use((_req, res) => {
  return res.status(404).json(
    buildOpenAiErrorPayload({
      message:
        'Unknown DABERHA API v1 endpoint. Available endpoints: GET /api/v1/models, POST /api/v1/chat/completions, GET /api/v1/usage.',
      type: 'invalid_request_error',
      code: 'endpoint_not_found',
    })
  );
});

