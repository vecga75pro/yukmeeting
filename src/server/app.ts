import express from 'express';
import { runAiConcierge } from './aiConcierge';
import { BookingRepository, BookingValidationError } from './repository';
import type { ResourceType, UserRole } from '../shared/types';

declare global {
  // Reuse repository instance across warm Vercel serverless invocations
  var __btpBookingRepo: BookingRepository | undefined;
}

export function getSharedRepository(): BookingRepository {
  if (!globalThis.__btpBookingRepo) {
    globalThis.__btpBookingRepo = new BookingRepository();
  }
  return globalThis.__btpBookingRepo;
}

export function createApiApp(): express.Express {
  const app = express();
  const repo = getSharedRepository();

  app.use((req, res, next) => {
    try {
      const hasPreparsedBody =
        req.method !== 'GET' &&
        req.method !== 'HEAD' &&
        req.body !== undefined;
      if (hasPreparsedBody) {
        (req as unknown as { _body?: boolean })._body = true;
      }
      next();
    } catch {
      res.status(400).json({ error: 'Format body permintaan tidak valid.' });
    }
  });
  app.use(express.json({ limit: '1mb' }));

  const extractAdminToken = (req: express.Request): string | null => {
    const headerToken = req.headers['x-admin-token'];
    if (typeof headerToken === 'string' && repo.verifyAdminToken(headerToken)) {
      return headerToken;
    }
    return null;
  };

  const resolveRole = (req: express.Request): UserRole => {
    return extractAdminToken(req) ? 'ADMIN' : 'USER';
  };

  const requireAdmin = (req: express.Request, res: express.Response): boolean => {
    if (!extractAdminToken(req)) {
      res.status(401).json({
        error: 'Sesi Admin tidak valid atau telah berakhir. Silakan login kembali.',
      });
      return false;
    }
    return true;
  };

  const parseResource = (val: unknown): ResourceType => {
    if (val === 'ZOOM_INTERNAL' || val === 'ZOOM_BERBAYAR') return val;
    return 'RUANG_RAPAT';
  };

  // --- Admin Auth Routes (Stateless HMAC Multi-Session) ---
  app.post('/api/auth/login', (req, res) => {
    try {
      const { username, password } = req.body || {};
      const admin = repo.verifyAdminLogin(String(username || ''), String(password || ''));
      const token = repo.createAdminToken(24);
      res.json({ token, admin });
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Gagal memproses login Admin.' });
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/session', (req, res) => {
    if (!extractAdminToken(req)) {
      res.json({ authenticated: false, admin: null });
      return;
    }
    res.json({ authenticated: true, admin: repo.getAdminInfo() });
  });

  app.patch('/api/auth/credentials', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const admin = repo.updateAdminCredentials({
        currentPassword: String(req.body?.currentPassword || ''),
        newUsername:
          typeof req.body?.newUsername === 'string' ? req.body.newUsername : undefined,
        newPassword:
          typeof req.body?.newPassword === 'string' ? req.body.newPassword : undefined,
        newDisplayName:
          typeof req.body?.newDisplayName === 'string'
            ? req.body.newDisplayName
            : undefined,
      });
      const token = repo.createAdminToken(24);
      res.json({ admin, token });
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui kredensial Admin.' });
    }
  });

  // Health & Config
  app.get('/api/health', (_req, res) => {
    const released = repo.releaseExpiredHolds();
    res.json({ ok: true, releasedExpiredCount: released, nowWib: new Date().toISOString() });
  });

  app.get('/api/config', (_req, res) => {
    res.json({ config: repo.getConfig() });
  });

  app.patch('/api/config', (req, res) => {
    if (!requireAdmin(req, res)) return;
    const adminInfo = repo.getAdminInfo();
    const updated = repo.updateConfig(req.body || {}, adminInfo.displayName);
    res.json({ config: updated });
  });

  // Availability & Calendar
  app.get('/api/availability', (req, res) => {
    const date = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Parameter date wajib berformat YYYY-MM-DD.' });
      return;
    }
    const resourceType = parseResource(req.query.resourceType);
    const role = resolveRole(req);
    const summary = repo.getDayAvailability(date, resourceType, role);
    res.json({ availability: summary, config: repo.getConfig() });
  });

  app.get('/api/availability/range', (req, res) => {
    const datesParam = String(req.query.dates || '');
    const resourceType = parseResource(req.query.resourceType);
    const role = resolveRole(req);
    const dates = datesParam
      .split(',')
      .map((d) => d.trim())
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .slice(0, 31);

    const summaries = dates.map((d) => repo.getDayAvailability(d, resourceType, role));
    res.json({ summaries });
  });

  // Bookings list & creation
  app.get('/api/bookings', (req, res) => {
    const role = resolveRole(req);
    res.json({ bookings: repo.listBookings(role) });
  });

  app.post('/api/bookings', (req, res) => {
    try {
      const result = repo.createBooking(req.body);
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: 'Validasi server gagal. Sesuai prinsip fail-safe, pengajuan tidak diproses.',
      });
    }
  });

  // Admin actions: Approve PENDING, Confirm Paid Zoom, Reject, Cancel, Escalate
  app.post('/api/bookings/:id/approve', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const booking = repo.adminApproveRegularBooking(
        req.params.id,
        req.body?.actorName || repo.getAdminInfo().displayName,
        req.body?.reason || 'Disetujui oleh Admin',
      );
      res.json({ booking });
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Gagal menyetujui pengajuan.' });
    }
  });

  app.post('/api/bookings/:id/confirm', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const booking = repo.adminConfirmPaidZoom(
        req.params.id,
        req.body?.actorName || repo.getAdminInfo().displayName,
        req.body?.reason || '',
      );
      res.json({ booking });
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Gagal memproses konfirmasi.' });
    }
  });

  app.post('/api/bookings/:id/reject', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const booking = repo.adminRejectBookingOrHold(
        req.params.id,
        req.body?.actorName || repo.getAdminInfo().displayName,
        req.body?.reason || '',
      );
      res.json({ booking });
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Gagal memproses penolakan.' });
    }
  });

  app.post('/api/bookings/:id/cancel', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const booking = repo.adminCancelBooking(
        req.params.id,
        req.body?.actorName || repo.getAdminInfo().displayName,
        req.body?.reason || '',
      );
      res.json({ booking });
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Gagal membatalkan jadwal.' });
    }
  });

  app.post('/api/bookings/:id/escalate', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const booking = repo.adminEscalateCancel(
        req.params.id,
        req.body?.actorName || repo.getAdminInfo().displayName,
        req.body?.reason || '',
      );
      res.json({ booking });
    } catch (err) {
      if (err instanceof BookingValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Gagal memproses eskalasi pimpinan.' });
    }
  });

  // Admin Audit Logs
  app.get('/api/audit-logs', (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json({ logs: repo.listAuditLogs('ADMIN') });
  });

  // Reset Demo Seed Data
  app.post('/api/demo/reset', (_req, res) => {
    repo.resetSeedData();
    res.json({ ok: true });
  });

  // Guardrailed AI Concierge (Server-Side Gemini API)
  app.post('/api/ai-concierge', async (req, res) => {
    try {
      const response = await runAiConcierge(repo, req.body);
      res.json(response);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal menghubungi layanan Agen AI.';
      res.status(502).json({ error: message });
    }
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[BTP API Error]', err);
      if (!res.headersSent) {
        res.status(500).json({
          error: `Kesalahan server internal: ${msg}`,
        });
      }
    },
  );

  return app;
}
