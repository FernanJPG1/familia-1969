import { BillingCycle, GRACE_DAYS, PLANS, PlanSlug } from './plans';

export interface BarberBillingSnapshot {
  isVipLifetime: boolean;
  paidPlan: 'basico' | 'inicio' | 'premium';
  paidUntil: string | Date | null;
}

export interface EffectiveEntitlement {
  effectivePlan: PlanSlug;
  weeklyBotLimit: number;
  remindersEnabled: boolean;
  inGrace: boolean;
  manualAgendaCrudEnabled: true;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Resolves effective barber tier with strict priority:
 * vip_lifetime -> active/3-day-grace paid plan (premium | inicio) -> Day-4 basico fallback.
 */
export function resolveBarberEntitlement(
  barber: BarberBillingSnapshot,
  nowUtc: Date = new Date()
): EffectiveEntitlement {
  if (barber.isVipLifetime) {
    return {
      effectivePlan: 'vip_lifetime',
      weeklyBotLimit: PLANS.vip_lifetime.weeklyBotLimit,
      remindersEnabled: true,
      inGrace: false,
      manualAgendaCrudEnabled: true,
    };
  }

  if (barber.paidPlan !== 'basico' && barber.paidUntil !== null) {
    const paidUntilDate =
      barber.paidUntil instanceof Date ? barber.paidUntil : new Date(barber.paidUntil);
    const graceCutoffMs = paidUntilDate.getTime() + GRACE_DAYS * MS_PER_DAY;
    const nowMs = nowUtc.getTime();

    if (nowMs < graceCutoffMs) {
      const plan = PLANS[barber.paidPlan];
      return {
        effectivePlan: plan.slug,
        weeklyBotLimit: plan.weeklyBotLimit,
        remindersEnabled: plan.remindersEnabled,
        inGrace: nowMs >= paidUntilDate.getTime(),
        manualAgendaCrudEnabled: true,
      };
    }
  }

  return {
    effectivePlan: 'basico',
    weeklyBotLimit: PLANS.basico.weeklyBotLimit,
    remindersEnabled: false,
    inGrace: false,
    manualAgendaCrudEnabled: true,
  };
}

/**
 * Computes the ISO week key (YYYY-Www) in America/Bogota (UTC-5, no DST).
 * Monday 00:00 through Sunday 23:59 Bogota time share the same quota week.
 */
export function getBogotaIsoWeekKey(date: Date = new Date()): string {
  const bogotaOffsetMs = -5 * 60 * 60 * 1000;
  const shifted = new Date(date.getTime() + bogotaOffsetMs);

  const utcDate = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate())
  );
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7);
  return `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function normalizeMrrCop(
  planSlug: PlanSlug,
  cycle: BillingCycle,
  amountCop: number
): number {
  if (planSlug === 'vip_lifetime' || planSlug === 'basico') {
    return 0;
  }
  return cycle === 'annual' ? Math.round(amountCop / 12) : amountCop;
}
