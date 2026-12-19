import type { IncomingMessage, ServerResponse } from 'http';
import { runAiConcierge, type AiConciergeRequestInput } from './aiConcierge';
import { BookingRepository, BookingValidationError } from './repository';
import type {
  AppConfig,
  CreateBookingPayload,
  ResourceType,
  UserRole,
} from '../shared/types';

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

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  if (res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function readJsonBody(
  req: IncomingMessage & { body?: unknown },
): Promise<Record<string, unknown>> {
  try {
    if (req.body !== undefined) {
      if (typeof req.body === 'string') {
        return req.body.trim() ? (JSON.parse(req.body) as Record<string, unknown>) : {};
      }
      if (Buffer.isBuffer(req.body)) {
        const str = req.body.toString('utf-8').trim();
        return str ? (JSON.parse(str) as Record<string, unknown>) : {};
      }
      if (typeof req.body === 'object' && req.body !== null) {
        return req.body as Record<string, unknown>;
      }
    }
  } catch {
    throw new BookingValidationError('Format body JSON tidak valid.', 400);
  }

  if (req.readableEnded) {
    return {};
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const maxBytes = 1024 * 1024;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new BookingValidationError('Ukuran payload melebihi batas 1 MB.', 413);
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new BookingValidationError('Format body JSON tidak valid.', 400);
  }
}

function getHeaderString(req: IncomingMessage, headerName: string): string | null {
  const val = req.headers[headerName.toLowerCase()];
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
  return null;
}

function parseResource(val: string | null): ResourceType {
  if (val === 'ZOOM_INTERNAL' || val === 'ZOOM_BERBAYAR') return val;
  return 'RUANG_RAPAT';
}

export async function handleApiRequest(
  req: IncomingMessage & { url?: string; body?: unknown },
  res: ServerResponse,
): Promise<void> {
  try {
    const repo = getSharedRepository();
    const method = (req.method || 'GET').toUpperCase();

    const rawUrl = (req as { originalUrl?: string }).originalUrl || req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    const rewrittenPath = parsed.searchParams.get('__path');
    let pathname = parsed.pathname;
    if (rewrittenPath !== null) {
      parsed.searchParams.delete('__path');
      const cleanPath = rewrittenPath.replace(/^\/+/, '');
      pathname = cleanPath ? `/api/${cleanPath}` : '/api';
    }
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }

    const extractAdminToken = (): string | null => {
      const token = getHeaderString(req, 'x-admin-token');
      if (token && repo.verifyAdminToken(token)) {
        return token;
      }
      return null;
    };

    const resolveRole = (): UserRole => (extractAdminToken() ? 'ADMIN' : 'USER');

    const requireAdmin = (): boolean => {
      if (!extractAdminToken()) {
        sendJson(res, 401, {
          error: 'Sesi Admin tidak valid atau telah berakhir. Silakan login kembali.',
        });
        return false;
      }
      return true;
    };

    // --- Admin Auth Routes ---
    if (method === 'POST' && pathname === '/api/auth/login') {
      try {
        const body = await readJsonBody(req);
        const admin = repo.verifyAdminLogin(
          String(body.username || ''),
          String(body.password || ''),
        );
        const token = repo.createAdminToken(24);
        sendJson(res, 200, { token, admin });
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        sendJson(res, 500, { error: 'Gagal memproses login Admin.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'GET' && pathname === '/api/auth/session') {
      if (!extractAdminToken()) {
        sendJson(res, 200, { authenticated: false, admin: null });
        return;
      }
      sendJson(res, 200, { authenticated: true, admin: repo.getAdminInfo() });
      return;
    }

    if (method === 'PATCH' && pathname === '/api/auth/credentials') {
      if (!requireAdmin()) return;
      try {
        const body = await readJsonBody(req);
        const admin = repo.updateAdminCredentials({
          currentPassword: String(body.currentPassword || ''),
          newUsername:
            typeof body.newUsername === 'string' ? body.newUsername : undefined,
          newPassword:
            typeof body.newPassword === 'string' ? body.newPassword : undefined,
          newDisplayName:
            typeof body.newDisplayName === 'string' ? body.newDisplayName : undefined,
        });
        const token = repo.createAdminToken(24);
        sendJson(res, 200, { admin, token });
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        sendJson(res, 500, { error: 'Gagal memperbarui kredensial Admin.' });
      }
      return;
    }

    // --- Health & Config ---
    if (method === 'GET' && (pathname === '/api/health' || pathname === '/api')) {
      const released = repo.releaseExpiredHolds();
      sendJson(res, 200, {
        ok: true,
        releasedExpiredCount: released,
        nowWib: new Date().toISOString(),
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/config') {
      sendJson(res, 200, { config: repo.getConfig() });
      return;
    }

    if (method === 'PATCH' && pathname === '/api/config') {
      if (!requireAdmin()) return;
      const body = await readJsonBody(req);
      const adminInfo = repo.getAdminInfo();
      const updated = repo.updateConfig(
        body as Partial<AppConfig>,
        adminInfo.displayName,
      );
      sendJson(res, 200, { config: updated });
      return;
    }

    // --- Availability & Calendar ---
    if (method === 'GET' && pathname === '/api/availability') {
      const date = String(parsed.searchParams.get('date') || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        sendJson(res, 400, { error: 'Parameter date wajib berformat YYYY-MM-DD.' });
        return;
      }
      const resourceType = parseResource(parsed.searchParams.get('resourceType'));
      const role = resolveRole();
      const summary = repo.getDayAvailability(date, resourceType, role);
      sendJson(res, 200, { availability: summary, config: repo.getConfig() });
      return;
    }

    if (method === 'GET' && pathname === '/api/availability/range') {
      const datesParam = String(parsed.searchParams.get('dates') || '');
      const resourceType = parseResource(parsed.searchParams.get('resourceType'));
      const role = resolveRole();
      const dates = datesParam
        .split(',')
        .map((d) => d.trim())
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .slice(0, 31);
      const summaries = dates.map((d) => repo.getDayAvailability(d, resourceType, role));
      sendJson(res, 200, { summaries });
      return;
    }

    // --- Bookings ---
    if (method === 'GET' && pathname === '/api/bookings') {
      const role = resolveRole();
      sendJson(res, 200, { bookings: repo.listBookings(role) });
      return;
    }

    if (method === 'POST' && pathname === '/api/bookings') {
      try {
        const body = await readJsonBody(req);
        const result = repo.createBooking(body as unknown as CreateBookingPayload);
        sendJson(res, 201, result);
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        sendJson(res, 500, {
          error:
            'Validasi server gagal. Sesuai prinsip fail-safe, pengajuan tidak diproses.',
        });
      }
      return;
    }

    // --- Admin Actions on Booking ID ---
    const bookingActionMatch = pathname.match(
      /^\/api\/bookings\/([^/]+)\/(approve|confirm|reject|cancel|escalate)$/,
    );
    if (method === 'POST' && bookingActionMatch) {
      if (!requireAdmin()) return;
      const bookingId = decodeURIComponent(bookingActionMatch[1]);
      const action = bookingActionMatch[2];
      try {
        const body = await readJsonBody(req);
        const actorName =
          typeof body.actorName === 'string' && body.actorName.trim()
            ? body.actorName
            : repo.getAdminInfo().displayName;
        const reason = typeof body.reason === 'string' ? body.reason : '';

        let booking;
        if (action === 'approve') {
          booking = repo.adminApproveRegularBooking(
            bookingId,
            actorName,
            reason || 'Disetujui oleh Admin',
          );
        } else if (action === 'confirm') {
          booking = repo.adminConfirmPaidZoom(bookingId, actorName, reason);
        } else if (action === 'reject') {
          booking = repo.adminRejectBookingOrHold(bookingId, actorName, reason);
        } else if (action === 'cancel') {
          booking = repo.adminCancelBooking(bookingId, actorName, reason);
        } else {
          booking = repo.adminEscalateCancel(bookingId, actorName, reason);
        }
        sendJson(res, 200, { booking });
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        sendJson(res, 500, { error: 'Gagal memproses pembaruan status pemesanan.' });
      }
      return;
    }

    // --- Audit Logs ---
    if (method === 'GET' && pathname === '/api/audit-logs') {
      if (!requireAdmin()) return;
      sendJson(res, 200, { logs: repo.listAuditLogs('ADMIN') });
      return;
    }

    // --- Demo Reset ---
    if (method === 'POST' && pathname === '/api/demo/reset') {
      repo.resetSeedData();
      sendJson(res, 200, { ok: true });
      return;
    }

    // --- Guardrailed AI Concierge ---
    if (method === 'POST' && pathname === '/api/ai-concierge') {
      try {
        const body = await readJsonBody(req);
        const response = await runAiConcierge(
          repo,
          body as unknown as AiConciergeRequestInput,
        );
        sendJson(res, 200, response);
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Gagal menghubungi layanan Agen AI.';
        sendJson(res, 502, { error: message });
      }
      return;
    }

    sendJson(res, 404, { error: `Endpoint tidak ditemukan: ${method} ${pathname}` });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[BTP API Error]', err);
    sendJson(res, 500, { error: `Kesalahan server: ${msg}` });
  }
}
