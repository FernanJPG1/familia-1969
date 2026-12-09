import { getBogotaIsoWeekKey } from '@familia1969/shared-domain';
import { createTenantClient } from '../../database/supabase';

export async function listBarberAppointments(accessToken: string, barberId: string, fromIso?: string, toIso?: string) {
  const db = createTenantClient(accessToken);
  let query = db
    .from('appointments')
    .select('id, client_name, client_phone, service_id, starts_at, ends_at, status, booking_origin, bogota_quota_week, notes')
    .eq('barber_id', barberId)
    .order('starts_at', { ascending: true });

  if (fromIso) query = query.gte('starts_at', fromIso);
  if (toIso) query = query.lte('starts_at', toIso);

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function createManualAppointment(
  accessToken: string,
  barberId: string,
  input: {
    client_name: string;
    client_phone?: string;
    service_id?: string | null;
    starts_at: string;
    duration_minutes?: number;
    buffer_minutes?: number;
    notes?: string;
  }
) {
  const db = createTenantClient(accessToken);
  const start = new Date(input.starts_at);
  const totalMin = (input.duration_minutes ?? 30) + (input.buffer_minutes ?? 0);
  const end = new Date(start.getTime() + totalMin * 60_000);
  const week = getBogotaIsoWeekKey(start);

  const { data, error } = await db
    .from('appointments')
    .insert({
      barber_id: barberId,
      client_name: input.client_name,
      client_phone: input.client_phone ?? '',
      service_id: input.service_id ?? null,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      status: 'CONFIRMED',
      booking_origin: 'MANUAL_BARBER',
      bogota_quota_week: week,
      notes: input.notes ?? '',
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateBarberAppointment(
  accessToken: string,
  barberId: string,
  appointmentId: string,
  patch: { status?: string; starts_at?: string; ends_at?: string; notes?: string }
) {
  const db = createTenantClient(accessToken);
  const { data, error } = await db
    .from('appointments')
    .update(patch)
    .eq('id', appointmentId)
    .eq('barber_id', barberId)
    .select()
    .single();

  if (error) throw error;
  return data;
}
