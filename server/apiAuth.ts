import {createClient, type SupabaseClient} from '@supabase/supabase-js';
import type {Request, Response} from 'express';

export interface AuthenticatedApiUser {
  id: string;
  user: {
    user_metadata?: Record<string, unknown>;
    email?: string;
  };
}

function getSupabaseConfig() {
  return {
    url: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    anonKey:
      process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

export function requireAdminClient(res: Response): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config.url || !config.anonKey || !config.serviceRoleKey) {
    res.status(503).json({
      error:
        'SOS server configuration is incomplete. Set Supabase URL, anon key, and service-role key.',
    });
    return null;
  }
  return createClient(config.url, config.serviceRoleKey, {
    auth: {persistSession: false, autoRefreshToken: false},
  });
}

export async function authenticateRequest(
  req: Request,
  res: Response,
): Promise<AuthenticatedApiUser> {
  const config = getSupabaseConfig();
  if (!config.url || !config.anonKey || !config.serviceRoleKey) {
    res.status(503).json({
      error:
        'SOS server configuration is incomplete. Set Supabase URL, anon key, and service-role key.',
    });
    throw new Error('SOS server configuration is incomplete.');
  }

  const authorization = req.headers.authorization;
  const accessToken =
    typeof authorization === 'string'
      ? authorization.match(/^Bearer\s+(.+)$/i)?.[1]
      : undefined;
  if (!accessToken) {
    res.status(401).json({error: 'A valid Supabase access token is required.'});
    throw new Error('Missing Supabase access token.');
  }

  const authClient = createClient(config.url, config.anonKey, {
    auth: {persistSession: false, autoRefreshToken: false},
  });
  const {data, error} = await authClient.auth.getUser(accessToken);
  if (error || !data.user) {
    res.status(401).json({error: 'Supabase access token is invalid or expired.'});
    throw new Error('Supabase token verification failed.');
  }
  return {
    id: data.user.id,
    user: {
      user_metadata: data.user.user_metadata,
      email: data.user.email,
    },
  };
}

export function isResponseSent(res: Response): boolean {
  return res.headersSent;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Provider request failed.';
}
