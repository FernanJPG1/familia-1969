import fs from 'node:fs';
import path from 'node:path';
import express, { Request, Response } from 'express';
import { requireBarberAuth } from './middlewares/auth.middleware';
import { createAppCorsMiddleware, securityHeadersMiddleware } from './middlewares/security.middleware';
import {
  createAppointmentHandler,
  getAppointmentsHandler,
  patchAppointmentHandler,
} from './modules/agenda/agenda.controller';
import {
  cancelAutoRenewal,
  createCheckoutSession,
  savePaymentSource,
} from './modules/billing/billing.service';
import { handleWompiWebhookPost } from './modules/billing/webhook.controller';
import {
  dispatchDueReminders,
  reconcileBilling,
  verifyInternalCronHmac,
} from './modules/jobs/internal-jobs.controller';
import {
  createServiceHandler,
  deleteServiceHandler,
  getServicesHandler,
  patchServiceHandler,
} from './modules/services/services.controller';
import {
  getPublicConfigHandler,
  getSettingsHandler,
  patchSettingsHandler,
  postAuthRegisterHandler,
  postConfirmVerificationHandler,
  postConsentHandler,
  postProfileHandler,
  postSendVerificationHandler,
} from './modules/settings/settings.controller';
import {
  handleEmbeddedSignupConnect,
  handleMetaWebhookChallenge,
  handleMetaWebhookPost,
} from './modules/whatsapp/webhook.controller';

export function createBarberApp() {
  const app = express();

  app.use(securityHeadersMiddleware);
  app.use(createAppCorsMiddleware());

  // Raw buffer required for X-Hub-Signature-256 verification before express.json()
  app.post('/api/webhooks/meta', express.raw({ type: 'application/json' }), handleMetaWebhookPost);
  app.get('/api/webhooks/meta', handleMetaWebhookChallenge);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, service: 'familia1969-barber' });
  });

  app.get('/api/public-config', getPublicConfigHandler);
  app.post('/api/auth/register', postAuthRegisterHandler);
  app.post('/api/webhooks/wompi', handleWompiWebhookPost);

  // Internal HMAC-protected cron endpoints
  app.post('/api/internal/jobs/dispatch-reminders', verifyInternalCronHmac, dispatchDueReminders);
  app.post('/api/internal/jobs/reconcile-billing', verifyInternalCronHmac, reconcileBilling);

  // Authenticated barber routes (RLS-scoped)
  app.get('/api/barber/settings', requireBarberAuth, getSettingsHandler);
  app.post('/api/barber/profile', requireBarberAuth, postProfileHandler);
  app.patch('/api/barber/settings', requireBarberAuth, patchSettingsHandler);
  app.post('/api/barber/consent', requireBarberAuth, postConsentHandler);
  app.post('/api/barber/verify/send', requireBarberAuth, postSendVerificationHandler);
  app.post('/api/barber/verify/confirm', requireBarberAuth, postConfirmVerificationHandler);

  app.get('/api/barber/appointments', requireBarberAuth, getAppointmentsHandler);
  app.post('/api/barber/appointments', requireBarberAuth, createAppointmentHandler);
  app.patch('/api/barber/appointments/:id', requireBarberAuth, patchAppointmentHandler);

  app.get('/api/barber/services', requireBarberAuth, getServicesHandler);
  app.post('/api/barber/services', requireBarberAuth, createServiceHandler);
  app.patch('/api/barber/services/:id', requireBarberAuth, patchServiceHandler);
  app.delete('/api/barber/services/:id', requireBarberAuth, deleteServiceHandler);

  app.post('/api/billing/checkout-session', requireBarberAuth, createCheckoutSession);
  app.post('/api/billing/payment-sources', requireBarberAuth, savePaymentSource);
  app.post('/api/billing/auto-renewal/cancel', requireBarberAuth, cancelAutoRenewal);
  app.post('/api/whatsapp/embedded-signup', requireBarberAuth, handleEmbeddedSignupConnect);

  // Static files fallback for local development and Vercel Express routing
  const candidatePublic = path.resolve(__dirname, '..', 'public');
  const publicDir = fs.existsSync(candidatePublic) ? candidatePublic : path.resolve(process.cwd(), 'public');
  app.use(express.static(publicDir));
  app.get('/', (_req: Request, res: Response) => res.sendFile(path.join(publicDir, 'index.html')));
  app.get('/app', (_req: Request, res: Response) => res.sendFile(path.join(publicDir, 'app.html')));
  app.get('/privacidad', (_req: Request, res: Response) => res.sendFile(path.join(publicDir, 'privacidad.html')));

  // Strict bundle/route isolation: unknown paths always return 404 here
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });

  return app;
}

const app = createBarberApp();
export default app;
