export interface DaySchedule {
  enabled: boolean;
  open: string;
  close: string;
  lunch_start?: string | null;
  lunch_end?: string | null;
}

export type WorkScheduleMap = Record<string, DaySchedule>;

export function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function generateAvailableSlots(
  schedule: WorkScheduleMap,
  dayKey: string,
  durationMinutes: number,
  bufferMinutes: number,
  busyRanges: Array<{ startMin: number; endMin: number }>
): string[] {
  const day = schedule[dayKey];
  if (!day || !day.enabled) return [];

  const openMin = parseTimeMinutes(day.open);
  const closeMin = parseTimeMinutes(day.close);
  const lunchStart = day.lunch_start ? parseTimeMinutes(day.lunch_start) : null;
  const lunchEnd = day.lunch_end ? parseTimeMinutes(day.lunch_end) : null;
  const step = Math.max(15, durationMinutes + bufferMinutes);

  const slots: string[] = [];
  for (let cur = openMin; cur + durationMinutes <= closeMin; cur += step) {
    const slotEnd = cur + durationMinutes + bufferMinutes;
    if (lunchStart !== null && lunchEnd !== null && cur < lunchEnd && slotEnd > lunchStart) {
      continue;
    }
    const overlaps = busyRanges.some((b) => cur < b.endMin && slotEnd > b.startMin);
    if (!overlaps) {
      const hh = String(Math.floor(cur / 60)).padStart(2, '0');
      const mm = String(cur % 60).padStart(2, '0');
      slots.push(`${hh}:${mm}`);
    }
  }
  return slots;
}
