import { describe, expect, it } from 'vitest';
import {
  PLANS,
  getBogotaIsoWeekKey,
  normalizeMrrCop,
  resolveBarberEntitlement,
} from '@familia1969/shared-domain';

describe('resolveBarberEntitlement', () => {
  const now = new Date('2026-12-08T15:00:00.000Z');

  it('gives highest priority to vip_lifetime regardless of paidPlan or paidUntil', () => {
    const result = resolveBarberEntitlement(
      {
        isVipLifetime: true,
        paidPlan: 'basico',
        paidUntil: null,
      },
      now
    );
    expect(result.effectivePlan).toBe('vip_lifetime');
    expect(result.weeklyBotLimit).toBe(Number.POSITIVE_INFINITY);
    expect(result.remindersEnabled).toBe(true);
    expect(result.inGrace).toBe(false);
    expect(result.manualAgendaCrudEnabled).toBe(true);
  });

  it('grants active premium and inicio limits before paidUntil', () => {
    const future = new Date(now.getTime() + 5 * 86400_000);
    const premium = resolveBarberEntitlement({ isVipLifetime: false, paidPlan: 'premium', paidUntil: future }, now);
    const inicio = resolveBarberEntitlement({ isVipLifetime: false, paidPlan: 'inicio', paidUntil: future }, now);

    expect(premium.effectivePlan).toBe('premium');
    expect(premium.weeklyBotLimit).toBe(Number.POSITIVE_INFINITY);
    expect(premium.inGrace).toBe(false);

    expect(inicio.effectivePlan).toBe('inicio');
    expect(inicio.weeklyBotLimit).toBe(25);
    expect(inicio.remindersEnabled).toBe(true);
    expect(inicio.inGrace).toBe(false);
  });

  it('preserves paid tier during the 3-day grace window and falls back to basico at Day 4', () => {
    const expired2DaysAgo = new Date(now.getTime() - 2 * 86400_000);
    const grace = resolveBarberEntitlement(
      { isVipLifetime: false, paidPlan: 'inicio', paidUntil: expired2DaysAgo },
      now
    );
    expect(grace.effectivePlan).toBe('inicio');
    expect(grace.inGrace).toBe(true);
    expect(grace.remindersEnabled).toBe(true);

    const exactDay4 = new Date(now.getTime() - 3 * 86400_000);
    const fallback = resolveBarberEntitlement(
      { isVipLifetime: false, paidPlan: 'premium', paidUntil: exactDay4 },
      now
    );
    expect(fallback.effectivePlan).toBe('basico');
    expect(fallback.weeklyBotLimit).toBe(7);
    expect(fallback.remindersEnabled).toBe(false);
    expect(fallback.inGrace).toBe(false);
    expect(fallback.manualAgendaCrudEnabled).toBe(true);
  });

  it('computes America/Bogota ISO week boundary across Sunday 23:59 and Monday 00:00 COT', () => {
    // Sunday 2026-12-06 23:59:00 COT == 2026-12-07 04:59:00 UTC
    const sunNight = new Date('2026-12-07T04:59:00.000Z');
    // Monday 2026-12-07 00:00:00 COT == 2026-12-07 05:00:00 UTC
    const monMorning = new Date('2026-12-07T05:00:00.000Z');

    expect(getBogotaIsoWeekKey(sunNight)).toBe('2026-W49');
    expect(getBogotaIsoWeekKey(monMorning)).toBe('2026-W50');
  });

  it('normalizes MRR for monthly, annual, basico, and vip_lifetime', () => {
    expect(normalizeMrrCop('vip_lifetime', 'monthly', 0)).toBe(0);
    expect(normalizeMrrCop('basico', 'monthly', 0)).toBe(0);
    expect(normalizeMrrCop('inicio', 'monthly', PLANS.inicio.monthlyPriceCop)).toBe(69900);
    expect(normalizeMrrCop('inicio', 'annual', PLANS.inicio.annualPriceCop)).toBe(59999);
    expect(normalizeMrrCop('premium', 'annual', PLANS.premium.annualPriceCop)).toBe(89999);
  });
});
