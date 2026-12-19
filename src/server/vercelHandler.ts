import type { IncomingMessage, ServerResponse } from 'http';
import { handleApiRequest } from './apiRouter';

export default async function handler(
  req: IncomingMessage & { url?: string; body?: unknown },
  res: ServerResponse,
): Promise<void> {
  await handleApiRequest(req, res);
}
