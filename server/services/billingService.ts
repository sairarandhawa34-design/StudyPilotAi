import crypto from 'node:crypto';
import { db } from '../db.ts';

export type SupportedCurrency = 'USD' | 'EUR' | 'GBP' | 'PKR';
export type PlanTier = 'free' | 'premium' | 'institution';

export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  tagline: string;
  monthlyUsdCents: number;
  docLimit: number;
  aiDailyLimit: number;
  features: string[];
}

const CURRENCY_RATES: Record<SupportedCurrency, { symbol: string; multiplier: number }> = {
  USD: { symbol: '$', multiplier: 1 },
  EUR: { symbol: '€', multiplier: 0.92 },
  GBP: { symbol: '£', multiplier: 0.79 },
  PKR: { symbol: 'Rs ', multiplier: 278 },
};

export const PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  free: {
    tier: 'free',
    name: 'Free Starter',
    tagline: 'Essential AI tutoring and study organization for individual learners.',
    monthlyUsdCents: 0,
    docLimit: 10,
    aiDailyLimit: 30,
    features: [
      'Up to 10 indexed study files (PDF, DOCX, PPTX, TXT, MD)',
      '30 AI tutor & generator queries per day',
      'Timed quizzes, flashcards & study planner',
    ],
  },
  premium: {
    tier: 'premium',
    name: 'Pro Scholar',
    tagline: 'Higher quotas, image OCR, document comparison & advanced analytics.',
    monthlyUsdCents: 1200,
    docLimit: 50,
    aiDailyLimit: 200,
    features: [
      'Up to 50 indexed study files including image OCR notes',
      '200 AI tutor & generator queries per day',
      'Document comparison, rubric insights & priority analytics',
    ],
  },
  institution: {
    tier: 'institution',
    name: 'Institution & Academy',
    tagline: 'Organization workspaces, multi-classroom LMS & centralized oversight.',
    monthlyUsdCents: 4900,
    docLimit: 250,
    aiDailyLimit: 1000,
    features: [
      'Up to 250 indexed institutional resources',
      '1,000 daily AI queries & classroom cohorts',
      'Verified certificates, teacher grade override & admin reports',
    ],
  },
};

export function normalizeCurrency(raw?: string | null): SupportedCurrency {
  const upper = (raw || 'USD').trim().toUpperCase();
  if (upper === 'EUR' || upper === 'GBP' || upper === 'PKR') return upper;
  return 'USD';
}

export function formatPlanPrice(monthlyUsdCents: number, currency: SupportedCurrency): {
  amountMinor: number;
  formatted: string;
  currency: SupportedCurrency;
} {
  if (monthlyUsdCents <= 0) {
    return { amountMinor: 0, formatted: `${CURRENCY_RATES[currency].symbol}0`, currency };
  }
  const rate = CURRENCY_RATES[currency];
  const convertedMajor = Math.round((monthlyUsdCents / 100) * rate.multiplier);
  return {
    amountMinor: convertedMajor * 100,
    formatted: `${rate.symbol}${convertedMajor.toLocaleString('en-US')}`,
    currency,
  };
}

export function getBillingCatalog(currency: SupportedCurrency) {
  return (['free', 'premium', 'institution'] as PlanTier[]).map((tier) => {
    const plan = PLAN_CATALOG[tier];
    return {
      ...plan,
      price: formatPlanPrice(plan.monthlyUsdCents, currency),
    };
  });
}

export function getUserSubscriptionUsage(userId: number) {
  const docsUsed = (
    db.prepare('SELECT COUNT(*) as c FROM documents WHERE user_id = ?').get(userId) as { c: number }
  ).c;
  const aiUsedToday = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM ai_telemetry WHERE user_id = ? AND date(created_at) = date('now') AND status != 'failed'"
      )
      .get(userId) as { c: number }
  ).c;
  return { docsUsed, aiUsedToday };
}

export interface CheckoutSessionResult {
  activated: boolean;
  configurationRequired?: boolean;
  checkoutUrl?: string;
  invoiceNumber: string;
  message?: string;
  error?: string;
}

export async function createCheckoutOrDowngrade(params: {
  userId: number;
  userEmail: string;
  planTier: PlanTier;
  currency: SupportedCurrency;
  originUrl: string;
}): Promise<{ statusCode: number; payload: CheckoutSessionResult }> {
  const invoiceNumber = `INV-${new Date().toISOString().slice(0, 7).replace('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  if (params.planTier === 'free') {
    db.prepare(
      "UPDATE subscriptions SET plan_tier = 'free', status = 'active', doc_limit = 10, ai_daily_limit = 30, updated_at = datetime('now') WHERE user_id = ?"
    ).run(params.userId);
    return {
      statusCode: 200,
      payload: {
        activated: true,
        invoiceNumber,
        message: 'Switched to Free Starter plan.',
      },
    };
  }

  const plan = PLAN_CATALOG[params.planTier];
  const price = formatPlanPrice(plan.monthlyUsdCents, params.currency);
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim() || '';

  if (!stripeKey) {
    db.prepare(
      'INSERT INTO payments (user_id, plan_tier, amount_cents, currency, gateway_status, gateway_reference, invoice_number) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(params.userId, params.planTier, price.amountMinor, params.currency, 'configuration_required', 'STRIPE_SECRET_KEY_MISSING', invoiceNumber);

    return {
      statusCode: 402,
      payload: {
        activated: false,
        configurationRequired: true,
        invoiceNumber,
        error:
          'Live billing requires STRIPE_SECRET_KEY in Settings > Secrets. Your billing request was logged without creating a fake payment.',
      },
    };
  }

  // Official Stripe Checkout Sessions API via fetch (no hardcoded keys or simulated success)
  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  form.set('customer_email', params.userEmail);
  form.set('client_reference_id', String(params.userId));
  form.set('metadata[user_id]', String(params.userId));
  form.set('metadata[plan_tier]', params.planTier);
  form.set('metadata[invoice_number]', invoiceNumber);
  form.set('subscription_data[metadata][user_id]', String(params.userId));
  form.set('subscription_data[metadata][plan_tier]', params.planTier);
  form.set('subscription_data[metadata][invoice_number]', invoiceNumber);
  form.set('success_url', `${params.originUrl}/?billing=success&invoice=${encodeURIComponent(invoiceNumber)}`);
  form.set('cancel_url', `${params.originUrl}/?billing=cancelled`);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', params.currency.toLowerCase());
  form.set('line_items[0][price_data][unit_amount]', String(price.amountMinor));
  form.set('line_items[0][price_data][recurring][interval]', 'month');
  form.set('line_items[0][price_data][product_data][name]', `StudyPilot AI — ${plan.name}`);

  const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  const stripeJson = (await stripeRes.json().catch(() => ({}))) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };

  if (!stripeRes.ok || !stripeJson.url) {
    db.prepare(
      'INSERT INTO payments (user_id, plan_tier, amount_cents, currency, gateway_status, gateway_reference, invoice_number) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(params.userId, params.planTier, price.amountMinor, params.currency, 'failed', stripeJson.error?.message || 'STRIPE_ERROR', invoiceNumber);

    return {
      statusCode: 502,
      payload: {
        activated: false,
        invoiceNumber,
        error: stripeJson.error?.message || 'Payment gateway declined session creation.',
      },
    };
  }

  db.prepare(
    'INSERT INTO payments (user_id, plan_tier, amount_cents, currency, gateway_status, gateway_reference, invoice_number) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(params.userId, params.planTier, price.amountMinor, params.currency, 'pending', stripeJson.id || '', invoiceNumber);

  return {
    statusCode: 200,
    payload: {
      activated: false,
      checkoutUrl: stripeJson.url,
      invoiceNumber,
      message: 'Checkout session created. Complete payment at the Stripe checkout URL to activate your plan.',
    },
  };
}

export function verifyStripeWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds = 300
): { valid: boolean; error?: string } {
  if (!signatureHeader || !webhookSecret) {
    return { valid: false, error: 'Missing Stripe-Signature header or webhook secret.' };
  }

  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestampStr = '';
  const signatures: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't') timestampStr = val;
    if (key === 'v1' && val) signatures.push(val);
  }

  const timestampSec = Number(timestampStr);
  if (!Number.isFinite(timestampSec) || timestampSec <= 0 || signatures.length === 0) {
    return { valid: false, error: 'Malformed Stripe-Signature header.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestampSec) > toleranceSeconds) {
    return { valid: false, error: 'Stripe webhook timestamp outside replay tolerance window.' };
  }

  const signedPayload = `${timestampStr}.${rawBody.toString('utf8')}`;
  const expectedSig = crypto.createHmac('sha256', webhookSecret).update(signedPayload, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');

  const matched = signatures.some((sig) => {
    try {
      const sigBuf = Buffer.from(sig, 'hex');
      return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  });

  return matched ? { valid: true } : { valid: false, error: 'Stripe webhook signature mismatch.' };
}

export interface StripeWebhookEventPayload {
  id?: string;
  type?: string;
  data?: {
    object?: Record<string, any>;
  };
}

function getTierLimits(tier: PlanTier) {
  if (tier === 'institution') return { docLimit: 250, aiDailyLimit: 1000 };
  if (tier === 'premium') return { docLimit: 50, aiDailyLimit: 200 };
  return { docLimit: 10, aiDailyLimit: 30 };
}

export function processStripeWebhookEvent(event: StripeWebhookEventPayload): {
  handled: boolean;
  eventType: string;
  action?: string;
} {
  const eventType = String(event.type || '');
  const obj = event.data?.object || {};
  const metadata = (obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {}) as Record<string, string>;

  if (eventType === 'checkout.session.completed') {
    const userId = Number(metadata.user_id || obj.client_reference_id || 0);
    const rawTier = String(metadata.plan_tier || 'premium');
    const planTier: PlanTier =
      rawTier === 'institution' ? 'institution' : rawTier === 'free' ? 'free' : 'premium';
    const invoiceNumber = String(metadata.invoice_number || '');
    const customerId = String(obj.customer || '');
    const subscriptionId = String(obj.subscription || '');
    const sessionId = String(obj.id || '');

    if (userId > 0) {
      const limits = getTierLimits(planTier);
      db.prepare(`
        UPDATE subscriptions
        SET plan_tier = ?,
            status = 'active',
            doc_limit = ?,
            ai_daily_limit = ?,
            stripe_customer_id = CASE WHEN ? != '' THEN ? ELSE stripe_customer_id END,
            stripe_subscription_id = CASE WHEN ? != '' THEN ? ELSE stripe_subscription_id END,
            updated_at = datetime('now')
        WHERE user_id = ?
      `).run(planTier, limits.docLimit, limits.aiDailyLimit, customerId, customerId, subscriptionId, subscriptionId, userId);

      if (invoiceNumber || sessionId) {
        const updated = db
          .prepare(`
            UPDATE payments
            SET gateway_status = 'succeeded',
                gateway_reference = COALESCE(NULLIF(?, ''), gateway_reference)
            WHERE user_id = ? AND (invoice_number = ? OR gateway_reference = ?)
          `)
          .run(sessionId, userId, invoiceNumber, sessionId);

        if (updated.changes === 0) {
          const amountMinor = Number(obj.amount_total) || PLAN_CATALOG[planTier].monthlyUsdCents;
          const currency = normalizeCurrency(String(obj.currency || 'USD'));
          db.prepare(
            'INSERT INTO payments (user_id, plan_tier, amount_cents, currency, gateway_status, gateway_reference, invoice_number) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).run(userId, planTier, amountMinor, currency, 'succeeded', sessionId, invoiceNumber || `INV-WH-${Date.now()}`);
        }
      }

      db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)').run(
        userId,
        'Subscription Plan Activated',
        `Your ${PLAN_CATALOG[planTier].name} plan is now active (${limits.docLimit} docs, ${limits.aiDailyLimit} daily AI queries).`,
        'billing'
      );
      db.prepare(
        'INSERT INTO audit_logs (user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, ?, ?)'
      ).run(userId, 'STRIPE_CHECKOUT_COMPLETED', 'subscription', planTier, JSON.stringify({ eventId: event.id || '', sessionId }));

      return { handled: true, eventType, action: `activated_${planTier}` };
    }
  }

  if (eventType === 'customer.subscription.updated' || eventType === 'customer.subscription.deleted') {
    const subscriptionId = String(obj.id || '');
    const customerId = String(obj.customer || '');
    const metaUserId = Number(metadata.user_id || 0);
    const subStatus = String(obj.status || (eventType === 'customer.subscription.deleted' ? 'canceled' : 'active'));

    const existingSub = (
      subscriptionId
        ? db.prepare('SELECT user_id, plan_tier FROM subscriptions WHERE stripe_subscription_id = ?').get(subscriptionId)
        : undefined
    ) as { user_id: number; plan_tier: PlanTier } | undefined
      || (customerId
        ? (db.prepare('SELECT user_id, plan_tier FROM subscriptions WHERE stripe_customer_id = ?').get(customerId) as
            | { user_id: number; plan_tier: PlanTier }
            | undefined)
        : undefined)
      || (metaUserId > 0
        ? (db.prepare('SELECT user_id, plan_tier FROM subscriptions WHERE user_id = ?').get(metaUserId) as
            | { user_id: number; plan_tier: PlanTier }
            | undefined)
        : undefined);

    if (existingSub) {
      if (eventType === 'customer.subscription.deleted' || subStatus === 'canceled' || subStatus === 'unpaid') {
        db.prepare(`
          UPDATE subscriptions
          SET plan_tier = 'free', status = 'cancelled', doc_limit = 10, ai_daily_limit = 30, updated_at = datetime('now')
          WHERE user_id = ?
        `).run(existingSub.user_id);
        db.prepare(
          'INSERT INTO audit_logs (user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, ?, ?)'
        ).run(existingSub.user_id, 'STRIPE_SUBSCRIPTION_CANCELLED', 'subscription', subscriptionId, JSON.stringify({ subStatus }));
        return { handled: true, eventType, action: 'downgraded_free' };
      } else {
        const rawTier = String(metadata.plan_tier || existingSub.plan_tier || 'premium');
        const planTier: PlanTier =
          rawTier === 'institution' ? 'institution' : rawTier === 'free' ? 'free' : 'premium';
        const limits = getTierLimits(planTier);
        const mappedStatus = subStatus === 'past_due' ? 'past_due' : 'active';
        db.prepare(`
          UPDATE subscriptions
          SET plan_tier = ?, status = ?, doc_limit = ?, ai_daily_limit = ?, updated_at = datetime('now')
          WHERE user_id = ?
        `).run(planTier, mappedStatus, limits.docLimit, limits.aiDailyLimit, existingSub.user_id);
        return { handled: true, eventType, action: `synced_${mappedStatus}` };
      }
    }
  }

  if (eventType === 'invoice.payment_failed') {
    const subscriptionId = String(obj.subscription || '');
    const customerId = String(obj.customer || '');
    const subRow = (
      subscriptionId
        ? db.prepare('SELECT user_id FROM subscriptions WHERE stripe_subscription_id = ?').get(subscriptionId)
        : customerId
        ? db.prepare('SELECT user_id FROM subscriptions WHERE stripe_customer_id = ?').get(customerId)
        : undefined
    ) as { user_id: number } | undefined;
    if (subRow) {
      db.prepare("UPDATE subscriptions SET status = 'past_due', updated_at = datetime('now') WHERE user_id = ?").run(subRow.user_id);
      db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)').run(
        subRow.user_id,
        'Payment Method Attention Needed',
        'A subscription renewal payment failed. Please update your billing method to keep Pro quotas active.',
        'billing'
      );
      return { handled: true, eventType, action: 'marked_past_due' };
    }
  }

  return { handled: false, eventType };
}

