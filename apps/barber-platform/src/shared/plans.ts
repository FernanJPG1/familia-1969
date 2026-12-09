export type PlanSlug = 'basico' | 'inicio' | 'premium' | 'vip_lifetime';
export type PaidPlanSlug = 'inicio' | 'premium';
export type BillingCycle = 'monthly' | 'annual';

export interface PlanDefinition {
  slug: PlanSlug;
  displayName: string;
  weeklyBotLimit: number;
  remindersEnabled: boolean;
  monthlyPriceCop: number;
  annualPriceCop: number;
  monthlyPriceCents: number;
  annualPriceCents: number;
}

export const PLANS: Record<PlanSlug, PlanDefinition> = {
  basico: {
    slug: 'basico',
    displayName: 'Básico',
    weeklyBotLimit: 7,
    remindersEnabled: false,
    monthlyPriceCop: 0,
    annualPriceCop: 0,
    monthlyPriceCents: 0,
    annualPriceCents: 0,
  },
  inicio: {
    slug: 'inicio',
    displayName: 'Inicio',
    weeklyBotLimit: 25,
    remindersEnabled: true,
    monthlyPriceCop: 69900,
    annualPriceCop: 719988,
    monthlyPriceCents: 6990000,
    annualPriceCents: 71998800,
  },
  premium: {
    slug: 'premium',
    displayName: 'Premium',
    weeklyBotLimit: Number.POSITIVE_INFINITY,
    remindersEnabled: true,
    monthlyPriceCop: 99900,
    annualPriceCop: 1079988,
    monthlyPriceCents: 9990000,
    annualPriceCents: 107998800,
  },
  vip_lifetime: {
    slug: 'vip_lifetime',
    displayName: 'VIP Lifetime',
    weeklyBotLimit: Number.POSITIVE_INFINITY,
    remindersEnabled: true,
    monthlyPriceCop: 0,
    annualPriceCop: 0,
    monthlyPriceCents: 0,
    annualPriceCents: 0,
  },
};

export const FAIR_USE_MONTHLY_UTILITY_CAP = 1500;
export const GRACE_DAYS = 3;
export const MAX_ACTIVE_CLIENT_BOOKINGS = 2;
export const POLICY_VERSION = '2026-12-v1';

export const DATA_CONTROLLER = {
  name: 'FERNAN JULIAN PEREZ GUTIERREZ',
  email: 'fernanscr@gmail.com',
} as const;
