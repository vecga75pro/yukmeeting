import express from 'express';
import { getSharedRepository, handleApiRequest } from './apiRouter';

export { getSharedRepository };

export function createApiApp(): express.Express {
  const app = express();
  app.use('/api', (req, res) => {
    void handleApiRequest(req, res);
  });
  return app;
}
