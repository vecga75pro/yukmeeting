import type { IncomingMessage, ServerResponse } from 'http';
import { handleApiRequest } from './apiRouter';

export default async function handler(
  req: IncomingMessage & { url?: string; originalUrl?: string; body?: unknown },
  res: ServerResponse,
): Promise<void> {
  try {
    await handleApiRequest(req, res);
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message : 'Kesalahan serverless tidak terduga';
    console.error('[BTP Vercel Handler Fatal Error]', {
      method: req.method,
      url: req.url,
      error: err instanceof Error ? err.stack || err.message : String(err),
    });
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: `Kesalahan server Vercel: ${safeMsg}` }));
    }
  }
}
