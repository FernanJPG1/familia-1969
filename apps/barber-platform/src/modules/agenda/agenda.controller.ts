import { Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import {
  createManualAppointment,
  listBarberAppointments,
  updateBarberAppointment,
} from './agenda.service';

export async function getAppointmentsHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const data = await listBarberAppointments(
    req.accessToken!,
    req.barberId!,
    req.query.from as string | undefined,
    req.query.to as string | undefined
  );
  res.status(200).json({ appointments: data });
}

export async function createAppointmentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const created = await createManualAppointment(req.accessToken!, req.barberId!, req.body);
  res.status(201).json({ appointment: created });
}

export async function patchAppointmentHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = String(req.params.id);
  const updated = await updateBarberAppointment(req.accessToken!, req.barberId!, id, req.body);
  res.status(200).json({ appointment: updated });
}
