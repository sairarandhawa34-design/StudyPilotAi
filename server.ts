import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { initDatabase, getNumericPlatformSetting } from './server/db.ts';
import { apiRateLimiter } from './server/auth.ts';
import { authRouter } from './server/routes/authRoutes.ts';
import { studentRouter } from './server/routes/studentRoutes.ts';
import { teacherAdminRouter } from './server/routes/teacherAdminRoutes.ts';

import {
  verifyStripeWebhookSignature,
  processStripeWebhookEvent,
  type StripeWebhookEventPayload,
} from './server/services/billingService.ts';

async function startServer() {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Stripe webhook requires unparsed raw body bytes for HMAC-SHA256 signature verification
  app.post('/api/webhooks/stripe', express.raw({ type: 'application/json', limit: '1mb' }), (req, res) => {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || '';
    if (!webhookSecret) {
      res.status(503).json({ error: 'Stripe webhook secret (STRIPE_WEBHOOK_SECRET) is not configured.' });
      return;
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    const sigHeader = req.header('stripe-signature');
    const check = verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret);
    if (!check.valid) {
      res.status(400).json({ error: check.error || 'Invalid Stripe webhook signature.' });
      return;
    }

    let eventPayload: StripeWebhookEventPayload;
    try {
      eventPayload = JSON.parse(rawBody.toString('utf8')) as StripeWebhookEventPayload;
    } catch {
      res.status(400).json({ error: 'Malformed webhook JSON payload.' });
      return;
    }

    const result = processStripeWebhookEvent(eventPayload);
    res.json({ received: true, ...result });
  });

  app.use(express.json({ limit: '2mb' }));
  app.use('/api', apiRateLimiter(120));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      paymentConfigured: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().length > 0),
      stripeWebhookConfigured: Boolean(
        process.env.STRIPE_WEBHOOK_SECRET && process.env.STRIPE_WEBHOOK_SECRET.trim().length > 0
      ),
      emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim().length > 0),
      maxUploadMb: getNumericPlatformSetting('max_upload_mb', 15, 1, 50),
    });
  });

  app.use('/api', authRouter);
  app.use('/api', studentRouter);
  app.use('/api', teacherAdminRouter);

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`StudyPilot AI server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
