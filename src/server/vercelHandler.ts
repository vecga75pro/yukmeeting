import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from './app';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

export default function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse,
) {
  try {
    if (!cachedApp) {
      cachedApp = createApiApp();
    }

    if (req.url) {
      const parsed = new URL(req.url, 'http://localhost');
      const rewrittenPath = parsed.searchParams.get('__path');
      if (rewrittenPath !== null) {
        parsed.searchParams.delete('__path');
        const qs = parsed.searchParams.toString();
        const cleanPath = rewrittenPath.replace(/^\/+/, '');
        req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
      }
    }

    return cachedApp(
      req as unknown as Parameters<typeof cachedApp>[0],
      res as unknown as Parameters<typeof cachedApp>[1],
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[BTP Vercel Handler Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: `Kesalahan server Vercel: ${msg}`,
        }),
      );
    }
  }
}
