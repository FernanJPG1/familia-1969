import { NextFunction, Request, Response } from 'express';
import { createTenantClient } from '../database/supabase';

export interface AuthenticatedRequest extends Request {
  barberId?: string;
  accessToken?: string;
}

export async function requireBarberAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'UNAUTHORIZED' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED' });
    return;
  }

  const client = createTenantClient(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) {
    res.status(401).json({ error: 'INVALID_SESSION' });
    return;
  }

  req.barberId = data.user.id;
  req.accessToken = token;
  next();
}
