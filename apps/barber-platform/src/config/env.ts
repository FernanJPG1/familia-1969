export interface BarberPlatformEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  APP_BASE_URL: string;
  BILLING_CHECKOUT_ENABLED: boolean;
  WOMPI_PUBLIC_KEY: string;
  WOMPI_PRIVATE_KEY: string;
  WOMPI_INTEGRITY_SECRET: string;
  WOMPI_EVENTS_SECRET: string;
  META_GRAPH_API_VERSION: string;
  META_APP_ID: string;
  META_APP_SECRET: string;
  META_WEBHOOK_VERIFY_TOKEN: string;
  META_SYSTEM_USER_TOKEN: string;
  META_EMBEDDED_SIGNUP_CONFIG_ID: string;
  META_COEXISTENCE_ENABLED: boolean;
  PLATFORM_SHARED_WA_PHONE_ID: string;
  PLATFORM_SHARED_WA_E164: string;
  WABA_TOKEN_ENCRYPTION_KEY: string;
  RESEND_API_KEY: string;
  INTERNAL_CRON_HMAC_SECRET: string;
}

let cachedEnv: BarberPlatformEnv | null = null;

function requireString(name: string, fallback = ''): string {
  const val = process.env[name] ?? fallback;
  if (!val && process.env.NODE_ENV === 'production') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

export function getEnv(): BarberPlatformEnv {
  if (cachedEnv) return cachedEnv;

  const wabaKey = requireString('WABA_TOKEN_ENCRYPTION_KEY', '0'.repeat(64));
  const keyBytes =
    wabaKey.length === 64 && /^[0-9a-fA-F]+$/.test(wabaKey)
      ? Buffer.from(wabaKey, 'hex').length
      : Buffer.from(wabaKey, 'utf8').length;

  if (keyBytes !== 32) {
    throw new Error('WABA_TOKEN_ENCRYPTION_KEY must be exactly 32 bytes (64 hex chars or 32 UTF-8 bytes)');
  }

  cachedEnv = {
    SUPABASE_URL: requireString('SUPABASE_URL', 'https://dtupdahfpbbijoxotuwq.supabase.co'),
    SUPABASE_ANON_KEY: requireString('SUPABASE_ANON_KEY'),
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    APP_BASE_URL: requireString('APP_BASE_URL', 'https://familia1969.com'),
    BILLING_CHECKOUT_ENABLED: process.env.BILLING_CHECKOUT_ENABLED === 'true',
    WOMPI_PUBLIC_KEY: process.env.WOMPI_PUBLIC_KEY ?? '',
    WOMPI_PRIVATE_KEY: process.env.WOMPI_PRIVATE_KEY ?? '',
    WOMPI_INTEGRITY_SECRET: process.env.WOMPI_INTEGRITY_SECRET ?? '',
    WOMPI_EVENTS_SECRET: process.env.WOMPI_EVENTS_SECRET ?? '',
    META_GRAPH_API_VERSION: process.env.META_GRAPH_API_VERSION ?? 'v21.0',
    META_APP_ID: process.env.META_APP_ID ?? '',
    META_APP_SECRET: process.env.META_APP_SECRET ?? '',
    META_WEBHOOK_VERIFY_TOKEN: process.env.META_WEBHOOK_VERIFY_TOKEN ?? '',
    META_SYSTEM_USER_TOKEN: process.env.META_SYSTEM_USER_TOKEN ?? '',
    META_EMBEDDED_SIGNUP_CONFIG_ID: process.env.META_EMBEDDED_SIGNUP_CONFIG_ID ?? '',
    META_COEXISTENCE_ENABLED: process.env.META_COEXISTENCE_ENABLED === 'true',
    PLATFORM_SHARED_WA_PHONE_ID: process.env.PLATFORM_SHARED_WA_PHONE_ID ?? '',
    PLATFORM_SHARED_WA_E164: process.env.PLATFORM_SHARED_WA_E164 ?? '',
    WABA_TOKEN_ENCRYPTION_KEY: wabaKey,
    RESEND_API_KEY: process.env.RESEND_API_KEY ?? '',
    INTERNAL_CRON_HMAC_SECRET: process.env.INTERNAL_CRON_HMAC_SECRET ?? '',
  };

  return cachedEnv;
}
