export interface MasterAdminEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ADMIN_BASE_URL: string;
}

export function getAdminEnv(): MasterAdminEnv {
  const url = process.env.SUPABASE_URL ?? 'https://dtupdahfpbbijoxotuwq.supabase.co';
  const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const adminBaseUrl = process.env.ADMIN_BASE_URL ?? 'https://admin.familia1969.com';

  if (process.env.NODE_ENV === 'production' && (!anonKey || !serviceRoleKey)) {
    throw new Error('Missing SUPABASE_ANON_KEY or SUPABASE_SERVICE_ROLE_KEY for master-admin');
  }

  return {
    SUPABASE_URL: url,
    SUPABASE_ANON_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
    ADMIN_BASE_URL: adminBaseUrl,
  };
}
