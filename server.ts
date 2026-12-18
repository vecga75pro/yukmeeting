import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiApp, getSharedRepository } from './src/server/app';

async function startServer() {
  const app = createApiApp();
  const PORT = Number(process.env.PORT) || 3000;
  const repo = getSharedRepository();

  // Background server-side auto-release check every 15 seconds (local/Node server only)
  const autoReleaseTimer = setInterval(() => {
    repo.releaseExpiredHolds();
  }, 15_000);
  autoReleaseTimer.unref?.();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server BTP Surabaya Booking berjalan pada http://0.0.0.0:${PORT}`);
  });
}

startServer();
