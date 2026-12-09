import { Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import {
  createBarberService,
  deleteBarberService,
  listBarberServices,
  updateBarberService,
} from './services.service';

export async function getServicesHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const services = await listBarberServices(req.accessToken!, req.barberId!);
  res.status(200).json({ services });
}

export async function createServiceHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const service = await createBarberService(req.accessToken!, req.barberId!, req.body);
  res.status(201).json({ service });
}

export async function patchServiceHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const service = await updateBarberService(req.accessToken!, req.barberId!, String(req.params.id), req.body);
  res.status(200).json({ service });
}

export async function deleteServiceHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  await deleteBarberService(req.accessToken!, req.barberId!, String(req.params.id));
  res.status(204).send();
}
