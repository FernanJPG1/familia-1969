import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { NextFunction, Request, Response } from 'express';
import { getAdminEnv } from '../config/env';

export interface AdminRequest extends Request {
  adminUserId?: string;
}

export function getAdminServiceDb(): SupabaseClient {
  const env = getAdminEnv();
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function decodeJwtAal(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { aal?: string };
    return payload.aal ?? null;
  } catch {
    return null;
  }
}

export async function requireMasterAdmin(
  req: AdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'UNAUTHORIZED' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (decodeJwtAal(token) !== 'aal2') {
    res.status(403).json({ error: 'MFA_AAL2_REQUIRED' });
    return;
  }

  const env = getAdminEnv();
  const authClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error } = await authClient.auth.getUser(token);
  if (error || !userData.user) {
    res.status(401).json({ error: 'INVALID_ADMIN_SESSION' });
    return;
  }

  const serviceDb = getAdminServiceDb();
  const { data: adminRow } = await serviceDb
    .from('admin_users')
    .select('user_id, is_active')
    .eq('user_id', userData.user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (!adminRow) {
    res.status(403).json({ error: 'ADMIN_ALLOWLIST_REQUIRED' });
    return;
  }

  req.adminUserId = userData.user.id;
  next();
}
