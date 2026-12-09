import { createTenantClient } from '../../database/supabase';

export async function listBarberServices(accessToken: string, barberId: string) {
  const db = createTenantClient(accessToken);
  const { data, error } = await db
    .from('services')
    .select('id, name, price_cop, duration_minutes, buffer_minutes, is_active')
    .eq('barber_id', barberId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function createBarberService(
  accessToken: string,
  barberId: string,
  input: { name: string; price_cop: number; duration_minutes: number; buffer_minutes?: number }
) {
  const db = createTenantClient(accessToken);
  const { data, error } = await db
    .from('services')
    .insert({
      barber_id: barberId,
      name: input.name,
      price_cop: input.price_cop,
      duration_minutes: input.duration_minutes,
      buffer_minutes: input.buffer_minutes ?? 0,
      is_active: true,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateBarberService(
  accessToken: string,
  barberId: string,
  serviceId: string,
  patch: Partial<{ name: string; price_cop: number; duration_minutes: number; buffer_minutes: number; is_active: boolean }>
) {
  const db = createTenantClient(accessToken);
  const { data, error } = await db
    .from('services')
    .update(patch)
    .eq('id', serviceId)
    .eq('barber_id', barberId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteBarberService(accessToken: string, barberId: string, serviceId: string) {
  const db = createTenantClient(accessToken);
  const { error } = await db.from('services').delete().eq('id', serviceId).eq('barber_id', barberId);
  if (error) throw error;
}
