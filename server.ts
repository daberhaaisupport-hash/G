import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { checkDatabaseHealth, closePool } from './src/db/index.ts';
import { adminRouter } from './src/server/routes/adminRoutes.ts';
import { adNetworkExtensionRouter } from './src/server/routes/adNetworkExtensionRoutes.ts';
import { adsterraRouter } from './src/server/routes/adsterraRoutes.ts';
import { aiRouter } from './src/server/routes/aiRoutes.ts';
import { apiCenterRouter } from './src/server/routes/apiCenterRoutes.ts';
import { apiGatewayRouter } from './src/server/routes/apiGatewayRoutes.ts';
import { authRouter } from './src/server/routes/authRoutes.ts';
import { certificationsRouter } from './src/server/routes/certificationsRoutes.ts';
import { couponRouter } from './src/server/routes/couponRoutes.ts';
import { dailyStreakRouter } from './src/server/routes/dailyStreakRoutes.ts';
import { engineRouter } from './src/server/routes/engineRoutes.ts';
import { giveawayRouter } from './src/server/routes/giveawayRoutes.ts';
import { globalPromotionRouter } from './src/server/routes/globalPromotionRoutes.ts';
import { governanceRouter } from './src/server/routes/governanceRoutes.ts';
import { groqRouter } from './src/server/routes/groqRoutes.ts';
import { languageRouter } from './src/server/routes/languageRoutes.ts';
import { monitoringRouter } from './src/server/routes/monitoringRoutes.ts';
import { paymentRouter } from './src/server/routes/paymentRoutes.ts';
import { personalIntelligenceRouter } from './src/server/routes/personalIntelligenceRoutes.ts';
import { pmRouter } from './src/server/routes/pmRoutes.ts';
import { publicRouter } from './src/server/routes/publicRoutes.ts';
import { smartLinkRouter } from './src/server/routes/smartLinkRoutes.ts';
import { subscriptionRouter } from './src/server/routes/subscriptionRoutes.ts';
import { supportRouter } from './src/server/routes/supportRoutes.ts';
import { superRouter } from './src/server/routes/superRoutes.ts';
import { walletRouter } from './src/server/routes/walletRoutes.ts';
import { workspaceRouter } from './src/server/routes/workspaceRoutes.ts';
import {
  aiMonitoringScheduler,
  recordServerErrorForMonitoring,
} from './src/server/aiMonitoringService.ts';
import { ensurePlatformSeeded } from './src/server/bootstrap.ts';
import { createCompressionMiddleware } from './src/server/compressionMiddleware.ts';
import { discoverAllVerifiedFreeCandidates } from './src/server/freeEngineHub.ts';
import { getVerifiedActiveModel, isGeminiConfigured } from './src/server/gemini.ts';
import { getGroqQuotaSnapshot, getLiveGroqModels, isGroqConfigured } from './src/server/groq.ts';
import { getNvidiaUltraStatus, isNvidiaConfigured } from './src/server/nvidia.ts';
import { securityHeadersMiddleware } from './src/server/security.ts';
import { virtualParticipantWorker } from './src/server/virtualParticipantWorker.ts';
import {
  startGlobalPromotionScheduler,
  stopGlobalPromotionScheduler,
} from './src/server/globalPromotionService.ts';
import {
  startAutonomousPromotionScheduler,
  stopAutonomousPromotionScheduler,
} from './src/server/autonomousPromotionService.ts';
import { loadPublicSigningCertMeta } from './src/server/androidSigningVault.ts';
import { buildAndroidAssetLinksDocument } from './src/utils/mobileAuthCallbackLogic.ts';
import { resolveHttpRouteStatus } from './src/utils/routeResolution.ts';
import { buildDynamicSitemapXml, injectRouteSeoIntoHtml } from './src/utils/ssrSeoHtml.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getRequestBaseUrl(req: express.Request): string {
  return (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

async function startServer() {
  const app = express();
  const portArgIndex = process.argv.indexOf('--port');
  const cliPort = portArgIndex !== -1 ? Number(process.argv[portArgIndex + 1]) : NaN;
  const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware);

  // Public Developer API Gateway (/api/v1/*) mounted BEFORE global compression & 16MB JSON parser:
  // - Uses its own strict token-only CORS + 256KB JSON cap + OpenAI-compatible JSON errors
  // - Never compressed/buffered so SSE streaming flushes tokens immediately
  // - Completely independent of website sessions or cookies
  app.use('/api/v1', apiGatewayRouter);

  // Optional Standalone API Gateway Mode (set API_GATEWAY_ONLY=true to deploy /api/v1 on an isolated Cloud Run service)
  if (process.env.API_GATEWAY_ONLY === 'true') {
    app.get('/api/health', async (_req, res) => {
      const dbHealth = await checkDatabaseHealth(2000);
      res.setHeader('Cache-Control', 'no-store');
      res.status(dbHealth.ok ? 200 : 503).json({
        ok: dbHealth.ok,
        status: dbHealth.ok ? 'healthy' : 'degraded',
        service: 'daberha-ai-api-gateway',
        mode: 'api_gateway_only',
        db: dbHealth,
        uptimeSec: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    });

    app.use((_req, res) => {
      res.status(404).type('application/json; charset=utf-8').json({
        error: {
          message:
            'DABERHA AI Standalone API Gateway. Use GET /api/v1/models, POST /api/v1/chat/completions, or GET /api/v1/usage.',
          type: 'invalid_request_error',
          param: null,
          code: 'endpoint_not_found',
        },
      });
    });

    const httpServer = app.listen(PORT, '0.0.0.0', () => {
      console.log(`DABERHA AI Standalone API Gateway running on http://0.0.0.0:${PORT}`);
      void ensurePlatformSeeded().catch((err) => console.error('Gateway seed warning:', err));
      void discoverAllVerifiedFreeCandidates(false).catch(() => {});
    });
    const shutdownGateway = () => {
      httpServer.close(() => {
        void closePool().finally(() => process.exit(0));
      });
      setTimeout(() => {
        void closePool().finally(() => process.exit(0));
      }, 8_000).unref();
    };
    process.once('SIGINT', shutdownGateway);
    process.once('SIGTERM', shutdownGateway);
    return;
  }

  app.use(createCompressionMiddleware());
  app.use(
    express.json({
      limit: '16mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '16mb' }));

  // SEO: robots.txt
  app.get('/robots.txt', (req, res) => {
    const baseUrl = getRequestBaseUrl(req);
    res
      .type('text/plain; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=3600')
      .send(
        [
          'User-agent: *',
          'Allow: /',
          'Disallow: /api/',
          'Disallow: /admin',
          'Disallow: /dashboard',
          'Disallow: /subscription',
          'Disallow: /verify-otp',
          'Disallow: /status',
          `Sitemap: ${baseUrl}/sitemap.xml`,
        ].join('\n')
      );
  });

  // Google AdSense: ads.txt
  app.get('/ads.txt', (_req, res) => {
    res
      .type('text/plain; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=86400')
      .send('google.com, pub-8771851942532402, DIRECT, f08c47fec0942fa0\n');
  });

  // Root Service Worker (sw.js)
  app.get('/sw.js', (_req, res) => {
    res
      .type('application/javascript; charset=utf-8')
      .setHeader('Cache-Control', 'no-cache')
      .send(
        [
          'self.options = {',
          '    "domain": "5gvci.com",',
          '    "zoneId": 12474195',
          '}',
          'self.lary = ""',
          "importScripts('https://5gvci.com/act/files/service-worker.min.js?r=sw')",
          '',
        ].join('\n')
      );
  });

  // ToolRadar domain ownership verification
  app.get('/.well-known/toolradar-verify.txt', (_req, res) => {
    res.type('text/plain; charset=utf-8').send('toolradar-verify-TxKBxjO2ZZ0UeqtWUzjl2A');
  });

  // Google Search Console HTML file ownership verification
  app.get('/google661dd2c9897a0685.html', (_req, res) => {
    res
      .type('text/html; charset=utf-8')
      .setHeader('Cache-Control', 'no-cache')
      .send('google-site-verification: google661dd2c9897a0685.html');
  });

  app.get('/google396b237f45f71abc.html', (_req, res) => {
    res
      .type('text/html; charset=utf-8')
      .setHeader('Cache-Control', 'no-cache')
      .send('google-site-verification: google396b237f45f71abc.html');
  });

  // Android Digital Asset Links (for signed APK / Verified HTTPS App Links)
  app.get('/.well-known/assetlinks.json', async (_req, res) => {
    const envFingerprints =
      process.env.ANDROID_APP_SHA256_FINGERPRINT ||
      process.env.ANDROID_APP_SHA256_CERT_FINGERPRINTS ||
      '';
    const certMeta = await loadPublicSigningCertMeta();
    const combinedFingerprints = [envFingerprints, certMeta?.certSha256 || '']
      .filter(Boolean)
      .join(',');
    const doc = buildAndroidAssetLinksDocument(
      process.env.ANDROID_APP_PACKAGE_NAME || certMeta?.packageName,
      combinedFingerprints
    );
    return res
      .type('application/json; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=300')
      .json(doc);
  });

  // SEO: Dynamic sitemap.xml generated directly from live guides & tools catalogs
  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = getRequestBaseUrl(req);
    const xml = buildDynamicSitemapXml(baseUrl);
    res
      .type('application/xml; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=3600')
      .send(xml);
  });

  // Health check endpoint (includes bounded DB ping for Cloud Run readiness/liveness)
  app.get('/api/health', async (_req, res) => {
    const dbHealth = await checkDatabaseHealth(2000);
    res.setHeader('Cache-Control', 'no-store');
    res.status(dbHealth.ok ? 200 : 503).json({
      ok: dbHealth.ok,
      status: dbHealth.ok ? 'healthy' : 'degraded',
      service: 'dabberha-ai',
      db: dbHealth,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // API Routes
  app.use('/api/auth', authRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/engines', engineRouter);
  app.use('/api/workspace', workspaceRouter);
  app.use('/api/groq', groqRouter);
  app.use('/api/pm', pmRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/subscriptions', subscriptionRouter);
  app.use('/api/payments', paymentRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/support', supportRouter);
  app.use('/api/super', superRouter);
  app.use('/api/intelligence', personalIntelligenceRouter);
  app.use('/api/giveaway', giveawayRouter);
  app.use('/api/api-center', apiCenterRouter);
  app.use('/api/monitoring', monitoringRouter);
  app.use('/api/languages', languageRouter);
  app.use('/api/ads', adsterraRouter);
  app.use('/api/smartlink', smartLinkRouter);
  app.use('/api/ad-network', adNetworkExtensionRouter);
  app.use('/api/governance', governanceRouter);
  app.use('/api/certifications', certificationsRouter);
  app.use('/api/promotion', globalPromotionRouter);
  app.use('/api/wallet', walletRouter);
  app.use('/api/daily-streak', dailyStreakRouter);
  app.use('/api/coupons', couponRouter);

  // API 404 fallback — guarantees /api/* NEVER falls through to Vite/HTML
  app.use('/api', (_req, res) => {
    res.status(404).type('application/json; charset=utf-8').json({
      error: 'نقطة النهاية المطلوبة غير موجودة.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'نقطة النهاية المطلوبة غير موجودة.' });
      }
      try {
        const resolved = resolveHttpRouteStatus(req.path);
        if (resolved.status === 301 && resolved.redirectTo) {
          const qsIndex = req.originalUrl.indexOf('?');
          const querySuffix = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
          return res.redirect(301, `${resolved.redirectTo}${querySuffix}`);
        }
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const seoHtml = injectRouteSeoIntoHtml(transformed, req.path, getRequestBaseUrl(req));
        if (resolved.status === 404 || resolved.status === 410 || !resolved.isIndexable) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        res
          .status(resolved.status)
          .type('text/html; charset=utf-8')
          .setHeader('Cache-Control', 'no-cache')
          .send(seoHtml);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    const distIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf-8')
      : '';

    app.use(
      express.static(distDir, {
        index: false,
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            normalized.includes('/src/assets/images/') ||
            /\.(?:webp|avif|png|jpg|jpeg|ico|svg|woff2?)$/i.test(normalized)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
          } else if (/(?:index\.html|pwa-sw\.js|manifest\.webmanifest)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    app.get('*', (req, res) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'نقطة النهاية المطلوبة غير موجودة.' });
      }
      const resolved = resolveHttpRouteStatus(req.path);
      if (resolved.status === 301 && resolved.redirectTo) {
        const qsIndex = req.originalUrl.indexOf('?');
        const querySuffix = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
        return res.redirect(301, `${resolved.redirectTo}${querySuffix}`);
      }
      if (!distIndexHtml) {
        return res.status(503).type('text/plain; charset=utf-8').send('Application build missing.');
      }
      const seoHtml = injectRouteSeoIntoHtml(distIndexHtml, req.path, getRequestBaseUrl(req));
      if (resolved.status === 404 || resolved.status === 410 || !resolved.isIndexable) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      }
      return res
        .status(resolved.status)
        .type('text/html; charset=utf-8')
        .setHeader('Cache-Control', 'no-cache')
        .send(seoHtml);
    });
  }

  // Global error handler (handles JSON syntax errors, payload-too-large 413, and unexpected server errors as JSON)
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const errObj = err as { status?: number; statusCode?: number; type?: string } | null;
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      return res.status(413).json({
        error: 'حجم البيانات أو الملف المرفق كبير جداً. يرجى اختيار ملف أصغر والمحاولة مجدداً.',
      });
    }
    if (errObj?.type === 'entity.parse.failed' || errObj?.status === 400) {
      return res.status(400).json({
        error: 'صيغة البيانات المرسلة إلى الخادم غير صالحة.',
      });
    }
    console.error('Unhandled Express error:', err);
    recordServerErrorForMonitoring({
      method: _req.method,
      path: _req.originalUrl || _req.path,
      statusCode: 500,
      message: err instanceof Error ? err.message : String(err),
    });
    return res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقاً.' });
  });

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dabberha AI server running on http://0.0.0.0:${PORT}`);
    // Pre-warm DB seed, background workers, quota counters, and provider model catalogs non-blockingly
    void ensurePlatformSeeded()
      .then(() => {
        startGlobalPromotionScheduler();
        startAutonomousPromotionScheduler();
        return Promise.all([
          virtualParticipantWorker.bootstrapOnServerStart(),
          aiMonitoringScheduler.bootstrapOnServerStart(PORT),
        ]);
      })
      .catch((err) => console.error('Worker bootstrap warning:', err));
    void discoverAllVerifiedFreeCandidates(false).catch(() => {});
    if (isGroqConfigured()) {
      void getLiveGroqModels().catch(() => {});
      void getGroqQuotaSnapshot().catch(() => {});
    }
    if (isGeminiConfigured()) {
      void getVerifiedActiveModel().catch(() => {});
    }
    if (isNvidiaConfigured()) {
      void getNvidiaUltraStatus().catch(() => {});
    }
  });

  let shuttingDown = false;
  const handleShutdownSignal = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopGlobalPromotionScheduler();
    stopAutonomousPromotionScheduler();
    virtualParticipantWorker.shutdown();
    aiMonitoringScheduler.shutdown();
    httpServer.close(() => {
      void closePool().finally(() => process.exit(0));
    });
    // Force exit safety timer for Cloud Run container termination
    setTimeout(() => {
      void closePool().finally(() => process.exit(0));
    }, 8_000).unref();
  };
  process.once('SIGINT', handleShutdownSignal);
  process.once('SIGTERM', handleShutdownSignal);
}

startServer().catch((err) => {
  console.error('Failed to start Dabberha AI server:', err);
  process.exit(1);
});
