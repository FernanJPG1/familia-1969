import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { Request, Response } from 'express';
import { getAdminEnv } from './config/env';
import {
  getAdminAuditLogs,
  getAdminOverview,
  getAdminPublicConfig,
  postVipSeat,
} from './controllers/admin.controller';
import { requireMasterAdmin } from './middlewares/admin-auth';

export function createMasterAdminApp() {
  const app = express();
  const env = getAdminEnv();

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || origin === env.ADMIN_BASE_URL || origin === 'http://localhost:3001') {
          cb(null, true);
          return;
        }
        cb(new Error('ADMIN_CORS_DENIED'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '512kb' }));

  app.get('/api/admin/public-config', getAdminPublicConfig);
  app.get('/api/admin/overview', requireMasterAdmin, getAdminOverview);
  app.post('/api/admin/vip-seats', requireMasterAdmin, postVipSeat);
  app.get('/api/admin/audit-logs', requireMasterAdmin, getAdminAuditLogs);

  const candidatePublic = path.resolve(__dirname, '..', 'public');
  const publicDir = fs.existsSync(candidatePublic) ? candidatePublic : path.resolve(process.cwd(), 'public');
  app.use(express.static(publicDir));
  app.get('/', (_req: Request, res: Response) => res.sendFile(path.join(publicDir, 'index.html')));

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });

  return app;
}

const app = createMasterAdminApp();
export default app;
