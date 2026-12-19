import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  buildWhatsappDeepLink,
  computeDayAvailability,
  DEFAULT_CONFIG,
  getResourceAccounts,
  intervalsOverlap,
  isBookingBlocking,
  timeToMinutes,
  toWibIsoString,
} from '../shared/schedule';
import type {
  AdminSessionInfo,
  AppConfig,
  AuditLogRecord,
  BookingRecord,
  CreateBookingPayload,
  DayAvailabilitySummary,
  ResourceType,
  UserRole,
} from '../shared/types';
import {
  createSeedState,
  hashPassword,
  verifyPassword,
  type DatabaseState,
} from './seedData';

const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.LAMBDA_TASK_ROOT,
);
const DATA_DIR = IS_SERVERLESS
  ? path.join('/tmp', 'btp_data')
  : path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'btp_booking_state.json');

export class BookingRepository {
  private state: DatabaseState;

  constructor() {
    const defaultCfg: AppConfig = {
      ...DEFAULT_CONFIG,
      adminWhatsapp: process.env.ADMIN_WHATSAPP_NUMBER || DEFAULT_CONFIG.adminWhatsapp,
    };
    this.state = this.loadOrSeed(defaultCfg);
    try {
      this.releaseExpiredHolds();
    } catch (err) {
      console.warn('[BTP Repo] Lewati auto-release saat startup:', err instanceof Error ? err.message : err);
    }
  }

  private loadOrSeed(defaultCfg: AppConfig): DatabaseState {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as DatabaseState;
        if (
          parsed &&
          parsed.schemaVersion === 4 &&
          parsed.adminAccount &&
          Array.isArray(parsed.bookings) &&
          parsed.config
        ) {
          return parsed;
        }
      }
    } catch (err) {
      console.warn('[BTP Repo] Gagal membaca state /tmp, memakai seed memori:', err instanceof Error ? err.message : err);
    }
    const seeded = createSeedState(defaultCfg);
    this.persist(seeded);
    return seeded;
  }

  private persist(nextState: DatabaseState = this.state): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(nextState, null, 2), 'utf-8');
    } catch (err) {
      // Tetap lanjut menggunakan state di memori apabila /tmp atau filesystem tidak dapat ditulis
      console.warn('[BTP Repo] Gagal menulis state ke disk, lanjut mode memori:', err instanceof Error ? err.message : err);
    }
  }

  // --- Single Admin Authentication & Credential Management ---

  public verifyAdminLogin(username: string, password: string): AdminSessionInfo {
    const acc = this.state.adminAccount;
    if (
      !username ||
      !password ||
      username.trim() !== acc.username ||
      !verifyPassword(password, acc.passwordSalt, acc.passwordHash)
    ) {
      throw new BookingValidationError('Username atau password Admin salah.', 401);
    }
    return {
      username: acc.username,
      displayName: acc.displayName,
    };
  }

  public getAdminInfo(): AdminSessionInfo {
    return {
      username: this.state.adminAccount.username,
      displayName: this.state.adminAccount.displayName,
    };
  }

  public updateAdminCredentials(params: {
    currentPassword: string;
    newUsername?: string;
    newPassword?: string;
    newDisplayName?: string;
  }): AdminSessionInfo {
    const acc = this.state.adminAccount;
    if (
      !params.currentPassword ||
      !verifyPassword(params.currentPassword, acc.passwordSalt, acc.passwordHash)
    ) {
      throw new BookingValidationError(
        'Password saat ini tidak sesuai. Perubahan kredensial ditolak.',
        401,
      );
    }

    const nextUsername = params.newUsername?.trim();
    if (nextUsername !== undefined) {
      if (nextUsername.length < 3 || /\s/.test(nextUsername)) {
        throw new BookingValidationError(
          'Username baru minimal 3 karakter dan tanpa spasi.',
          400,
        );
      }
      acc.username = nextUsername;
    }

    if (params.newPassword && params.newPassword.length > 0) {
      if (params.newPassword.length < 4) {
        throw new BookingValidationError(
          'Password baru minimal 4 karakter.',
          400,
        );
      }
      const hashed = hashPassword(params.newPassword);
      acc.passwordSalt = hashed.salt;
      acc.passwordHash = hashed.hash;
    }

    if (params.newDisplayName && params.newDisplayName.trim()) {
      acc.displayName = params.newDisplayName.trim();
    }

    acc.credVersion = (acc.credVersion || 1) + 1;

    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: 'SISTEM-ADMIN',
      timestampIso: new Date().toISOString(),
      action: 'UPDATE_ADMIN_ACCOUNT',
      oldStatus: 'CONFIG',
      newStatus: 'CONFIG',
      actorRole: 'ADMIN',
      actorName: acc.displayName,
      reason: `Kredensial Admin diperbarui (username: ${acc.username})`,
      resourceLabel: 'Akun Admin Tunggal',
      meetingSummary: 'Pembaruan Username / Password Admin',
    });

    this.persist();
    return this.getAdminInfo();
  }

  private getSessionSecret(): string {
    if (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim()) {
      return process.env.ADMIN_SESSION_SECRET.trim();
    }
    const serverlessSeed = process.env.VERCEL_PROJECT_ID || process.env.VERCEL_URL;
    if (serverlessSeed) {
      return crypto
        .createHash('sha256')
        .update(`btp-surabaya-session:${serverlessSeed}`)
        .digest('hex');
    }
    return this.state.sessionSecret || 'btp-surabaya-local-fallback-secret';
  }

  public createAdminToken(ttlHours: number = 24): string {
    const acc = this.state.adminAccount;
    const payload = {
      sub: acc.username,
      ver: acc.credVersion || 1,
      exp: Date.now() + ttlHours * 60 * 60 * 1000,
      jti: crypto.randomBytes(8).toString('hex'),
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getSessionSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  public verifyAdminToken(token: string | null | undefined): boolean {
    try {
      if (!token || typeof token !== 'string') return false;
      const parts = token.split('.');
      if (parts.length !== 2) return false;
      const [encoded, sig] = parts;
      const expectedSig = crypto
        .createHmac('sha256', this.getSessionSecret())
        .update(encoded)
        .digest('base64url');
      const sigBuf = Buffer.from(sig);
      const expBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return false;
      }
      const payload = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf-8'),
      ) as {
        sub?: string;
        ver?: number;
        exp?: number;
      };
      const acc = this.state.adminAccount;
      if (!payload.exp || payload.exp <= Date.now()) return false;
      if (payload.sub !== acc.username) return false;
      if (payload.ver !== (acc.credVersion || 1)) return false;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Server-side timestamp auto-release:
   * Any PENDING_HOLD with expires_at <= now() automatically transitions to EXPIRED.
   */
  public releaseExpiredHolds(nowMs: number = Date.now()): number {
    let released = 0;
    const nowIso = new Date(nowMs).toISOString();

    for (const booking of this.state.bookings) {
      if (
        booking.status === 'PENDING_HOLD' &&
        booking.expiresAtIso &&
        new Date(booking.expiresAtIso).getTime() <= nowMs
      ) {
        booking.status = 'EXPIRED';
        booking.statusReason =
          'Hold 1 jam berakhir otomatis tanpa konfirmasi Admin (slot dilepas)';
        booking.updatedAtIso = nowIso;
        released += 1;

        this.state.auditLogs.unshift({
          id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          bookingId: booking.id,
          timestampIso: nowIso,
          action: 'AUTO_EXPIRE',
          oldStatus: 'PENDING_HOLD',
          newStatus: 'EXPIRED',
          actorRole: 'SISTEM',
          actorName: 'Auto-Release Server',
          reason:
            'Melewati expires_at (1 jam) tanpa konfirmasi Admin; slot kembali tersedia',
          resourceLabel: booking.resourceLabel,
          meetingSummary: booking.isSensitive
            ? 'Agenda Internal (Terbatas)'
            : booking.title,
        });
      }
    }

    if (released > 0) {
      this.persist();
    }
    return released;
  }

  public getConfig(): AppConfig {
    return { ...this.state.config };
  }

  public updateConfig(
    patch: Partial<AppConfig>,
    actorName: string = 'Admin Kerumahtanggaan',
  ): AppConfig {
    const prev = { ...this.state.config };
    const next: AppConfig = {
      ...prev,
      openHour:
        typeof patch.openHour === 'number'
          ? Math.max(6, Math.min(11, patch.openHour))
          : prev.openHour,
      closeHour:
        typeof patch.closeHour === 'number'
          ? Math.max(13, Math.min(21, patch.closeHour))
          : prev.closeHour,
      zoomInternalCount:
        typeof patch.zoomInternalCount === 'number'
          ? Math.max(1, Math.min(10, patch.zoomInternalCount))
          : prev.zoomInternalCount,
      zoomInternalLink:
        typeof patch.zoomInternalLink === 'string' && patch.zoomInternalLink.trim()
          ? patch.zoomInternalLink.trim()
          : prev.zoomInternalLink,
      zoomInternalMeetingId:
        typeof patch.zoomInternalMeetingId === 'string' &&
        patch.zoomInternalMeetingId.trim()
          ? patch.zoomInternalMeetingId.trim()
          : prev.zoomInternalMeetingId,
      zoomInternalPasscode:
        typeof patch.zoomInternalPasscode === 'string' &&
        patch.zoomInternalPasscode.trim()
          ? patch.zoomInternalPasscode.trim()
          : prev.zoomInternalPasscode,
      fullThresholdPercent:
        typeof patch.fullThresholdPercent === 'number'
          ? Math.max(50, Math.min(100, patch.fullThresholdPercent))
          : prev.fullThresholdPercent,
      adminWhatsapp:
        typeof patch.adminWhatsapp === 'string' && patch.adminWhatsapp.trim()
          ? patch.adminWhatsapp.replace(/[^\d]/g, '')
          : prev.adminWhatsapp,
    };

    this.state.config = next;
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: 'SISTEM-CONFIG',
      timestampIso: new Date().toISOString(),
      action: 'UPDATE_CONFIG',
      oldStatus: 'CONFIG',
      newStatus: 'CONFIG',
      actorRole: 'ADMIN',
      actorName,
      reason: `Konfigurasi diperbarui: Jam ${String(next.openHour).padStart(2, '0')}:00–${String(next.closeHour).padStart(2, '0')}:00 WIB, Meeting ID: ${next.zoomInternalMeetingId}, Ambang Penuh: ${next.fullThresholdPercent}%`,
      resourceLabel: 'Konfigurasi Sistem',
      meetingSummary: 'Parameter Operasional & Zoom Kantor',
    });

    this.persist();
    return { ...next };
  }

  public resetSeedData(): DatabaseState {
    const cfg = this.getConfig();
    this.state = createSeedState(cfg, Date.now(), this.state.adminAccount);
    this.persist();
    return this.state;
  }

  public redactBookingForRole(
    booking: BookingRecord,
    role: UserRole,
  ): BookingRecord {
    if (role === 'ADMIN') {
      return { ...booking };
    }
    return {
      ...booking,
      title: booking.isSensitive
        ? 'Agenda Internal Pimpinan (Terbatas)'
        : booking.title,
      requesterWhatsapp: undefined,
      paymentNote: undefined,
    };
  }

  public listBookings(role: UserRole): BookingRecord[] {
    this.releaseExpiredHolds();
    return [...this.state.bookings]
      .sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return a.startTime.localeCompare(b.startTime);
      })
      .map((b) => this.redactBookingForRole(b, role));
  }

  public getDayAvailability(
    date: string,
    resourceType: ResourceType,
    role: UserRole,
  ): DayAvailabilitySummary {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const redactedBookings = this.state.bookings.map((b) =>
      this.redactBookingForRole(b, role),
    );
    return computeDayAvailability(
      date,
      resourceType,
      redactedBookings,
      this.state.config,
      nowMs,
    );
  }

  public listAuditLogs(role: UserRole): AuditLogRecord[] {
    this.releaseExpiredHolds();
    if (role !== 'ADMIN') {
      return [];
    }
    return [...this.state.auditLogs].sort((a, b) =>
      b.timestampIso.localeCompare(a.timestampIso),
    );
  }

  /**
   * Fail-safe server validation & booking creation:
   * - RUANG_RAPAT & ZOOM_INTERNAL start as PENDING (awaiting Admin approval)
   * - ZOOM_BERBAYAR starts as PENDING_HOLD (1 hour) + generates wa.me link
   */
  public createBooking(payload: CreateBookingPayload): {
    booking: BookingRecord;
    whatsappUrl?: string;
  } {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);

    const cfg = this.state.config;
    const {
      resourceType,
      resourceAccountId,
      date,
      startTime,
      endTime,
      title,
      meetingType,
      isSensitive,
      requesterName,
      requesterUnit,
      requesterWhatsapp,
      paymentNote,
    } = payload;

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BookingValidationError('Format tanggal tidak valid (gunakan YYYY-MM-DD).', 400);
    }
    if (!startTime || !endTime || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      throw new BookingValidationError('Format jam mulai/selesai tidak valid.', 400);
    }
    if (!title.trim() || !requesterName.trim() || !requesterUnit.trim() || !requesterWhatsapp.trim()) {
      throw new BookingValidationError(
        'Judul rapat, nama pemohon, unit kerja, dan nomor WhatsApp wajib diisi.',
        400,
      );
    }

    const startMins = timeToMinutes(startTime);
    const endMins = timeToMinutes(endTime);
    const durationMinutes = endMins - startMins;

    if (durationMinutes < 60 || durationMinutes % 60 !== 0) {
      throw new BookingValidationError(
        'Durasi rapat harus kelipatan 60 menit (minimal 60 menit).',
        400,
      );
    }

    const openMins = cfg.openHour * 60;
    const closeMins = cfg.closeHour * 60;
    if (startMins < openMins || endMins > closeMins) {
      throw new BookingValidationError(
        `Pengajuan berada di luar jam operasional (${String(cfg.openHour).padStart(2, '0')}:00–${String(cfg.closeHour).padStart(2, '0')}:00 WIB).`,
        400,
      );
    }

    const breakStartMins = timeToMinutes(cfg.breakStart);
    const breakEndMins = timeToMinutes(cfg.breakEnd);
    if (intervalsOverlap(startMins, endMins, breakStartMins, breakEndMins)) {
      throw new BookingValidationError(
        `Waktu beririsan dengan jeda istirahat ${cfg.breakStart}–${cfg.breakEnd} WIB yang diblokir otomatis.`,
        409,
      );
    }

    const daySummary = computeDayAvailability(
      date,
      resourceType,
      this.state.bookings,
      cfg,
      nowMs,
    );

    if (daySummary.isFull) {
      throw new BookingValidationError(
        `Tanggal ${date} berstatus PENUH (${daySummary.occupancyPercent}% >= ${cfg.fullThresholdPercent}%) untuk resource ini. Pemesanan langsung dinonaktifkan; gunakan Saran Alternatif AI.`,
        409,
      );
    }

    const accounts = getResourceAccounts(resourceType, cfg);
    let targetAccount = accounts.find((a) => a.id === resourceAccountId);

    if (!targetAccount) {
      targetAccount = accounts.find((acc) => {
        return !this.state.bookings.some((b) => {
          if (b.date !== date || b.resourceType !== resourceType || b.resourceAccountId !== acc.id) {
            return false;
          }
          if (!isBookingBlocking(b, nowMs)) return false;
          return intervalsOverlap(
            startMins,
            endMins,
            timeToMinutes(b.startTime),
            timeToMinutes(b.endTime),
          );
        });
      });
    }

    if (!targetAccount) {
      throw new BookingValidationError(
        'Seluruh akun pada rentang jam tersebut sudah terpakai atau sedang menunggu persetujuan.',
        409,
      );
    }

    const conflict = this.state.bookings.find((b) => {
      if (
        b.date !== date ||
        b.resourceType !== resourceType ||
        b.resourceAccountId !== targetAccount!.id
      ) {
        return false;
      }
      if (!isBookingBlocking(b, nowMs)) return false;
      return intervalsOverlap(
        startMins,
        endMins,
        timeToMinutes(b.startTime),
        timeToMinutes(b.endTime),
      );
    });

    if (conflict) {
      throw new BookingValidationError(
        `Bentrok jadwal terdeteksi dengan ${conflict.id} (${conflict.startTime}–${conflict.endTime} WIB · ${conflict.status}). Pengajuan ditolak.`,
        409,
      );
    }

    const createdAtIso = new Date(nowMs).toISOString();
    const isPaidZoom = resourceType === 'ZOOM_BERBAYAR';
    const status = isPaidZoom ? 'PENDING_HOLD' : 'PENDING';
    const expiresAtIso = isPaidZoom
      ? new Date(nowMs + (cfg.holdDurationMinutes || 60) * 60 * 1000).toISOString()
      : null;

    const newBooking: BookingRecord = {
      id: `BKG-${new Date(nowMs).getFullYear()}-${String(this.state.bookings.length + 101).padStart(3, '0')}`,
      resourceType,
      resourceAccountId: targetAccount.id,
      resourceLabel: targetAccount.label,
      date,
      startTime,
      endTime,
      startAtIso: toWibIsoString(date, startTime),
      endAtIso: toWibIsoString(date, endTime),
      durationMinutes,
      title: title.trim(),
      meetingType: meetingType.trim() || 'Rapat Internal',
      isSensitive: Boolean(isSensitive),
      requesterName: requesterName.trim(),
      requesterUnit: requesterUnit.trim(),
      requesterWhatsapp: requesterWhatsapp.trim(),
      paymentNote: isPaidZoom
        ? paymentNote?.trim() || 'Menunggu verifikasi Admin via WhatsApp'
        : undefined,
      status,
      statusReason: isPaidZoom
        ? 'Penahanan sementara 1 jam; menunggu verifikasi Admin'
        : 'Menunggu persetujuan (approval) Admin',
      createdAtIso,
      expiresAtIso,
      updatedAtIso: createdAtIso,
    };

    this.state.bookings.push(newBooking);
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: newBooking.id,
      timestampIso: createdAtIso,
      action: isPaidZoom ? 'CREATE_HOLD' : 'CREATE_BOOKING',
      oldStatus: 'NONE',
      newStatus: status,
      actorRole: 'USER',
      actorName: `${newBooking.requesterName} (${newBooking.requesterUnit})`,
      reason: isPaidZoom
        ? 'Submit Zoom berbayar; data PENDING_HOLD disimpan sebelum tautan WhatsApp dibuka'
        : 'Submit pengajuan baru berstatus PENDING menunggu approval Admin',
      resourceLabel: newBooking.resourceLabel,
      meetingSummary: newBooking.isSensitive
        ? 'Agenda Internal Pimpinan (Terbatas)'
        : newBooking.title,
    });

    this.persist();

    return {
      booking: newBooking,
      whatsappUrl: isPaidZoom
        ? buildWhatsappDeepLink(newBooking, cfg.adminWhatsapp)
        : undefined,
    };
  }

  // --- Admin Approvals, Rejections, Cancellations & Escalation ---

  public adminApproveRegularBooking(
    bookingId: string,
    actorName: string,
    reason: string,
  ): BookingRecord {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);

    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError('Data pemesanan tidak ditemukan.', 404);
    }
    if (booking.status !== 'PENDING') {
      throw new BookingValidationError(
        `Hanya pengajuan berstatus PENDING yang dapat disetujui (status saat ini: ${booking.status}).`,
        409,
      );
    }

    const oldStatus = booking.status;
    booking.status = 'CONFIRMED';
    booking.statusReason = reason.trim() || 'Disetujui Admin Kerumahtanggaan';
    booking.updatedAtIso = new Date(nowMs).toISOString();

    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: 'APPROVE_BOOKING',
      oldStatus,
      newStatus: 'CONFIRMED',
      actorRole: 'ADMIN',
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: booking.statusReason,
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title,
    });

    this.persist();
    return { ...booking };
  }

  public adminConfirmPaidZoom(
    bookingId: string,
    actorName: string,
    reason: string,
  ): BookingRecord {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);

    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError('Data pemesanan tidak ditemukan.', 404);
    }
    if (booking.status !== 'PENDING_HOLD') {
      throw new BookingValidationError(
        `Hanya pengajuan berstatus PENDING_HOLD yang dapat dikonfirmasi (status saat ini: ${booking.status}).`,
        409,
      );
    }
    if (!reason.trim()) {
      throw new BookingValidationError('Catatan verifikasi wajib diisi.', 400);
    }

    const oldStatus = booking.status;
    booking.status = 'CONFIRMED';
    booking.expiresAtIso = null;
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();

    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: 'CONFIRM_HOLD',
      oldStatus,
      newStatus: 'CONFIRMED',
      actorRole: 'ADMIN',
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title,
    });

    this.persist();
    return { ...booking };
  }

  public adminRejectBookingOrHold(
    bookingId: string,
    actorName: string,
    reason: string,
  ): BookingRecord {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);

    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError('Data pemesanan tidak ditemukan.', 404);
    }
    if (booking.status !== 'PENDING' && booking.status !== 'PENDING_HOLD') {
      throw new BookingValidationError(
        `Hanya pengajuan berstatus PENDING / PENDING_HOLD yang dapat ditolak (status saat ini: ${booking.status}).`,
        409,
      );
    }
    if (!reason.trim()) {
      throw new BookingValidationError('Alasan penolakan wajib diisi.', 400);
    }

    const oldStatus = booking.status;
    booking.status = 'REJECTED';
    booking.expiresAtIso = null;
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();

    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: oldStatus === 'PENDING_HOLD' ? 'REJECT_HOLD' : 'REJECT_BOOKING',
      oldStatus,
      newStatus: 'REJECTED',
      actorRole: 'ADMIN',
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title,
    });

    this.persist();
    return { ...booking };
  }

  public adminCancelBooking(
    bookingId: string,
    actorName: string,
    reason: string,
  ): BookingRecord {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);

    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError('Data pemesanan tidak ditemukan.', 404);
    }
    if (booking.status !== 'CONFIRMED' && booking.status !== 'PENDING') {
      throw new BookingValidationError(
        `Hanya jadwal berstatus CONFIRMED atau PENDING yang dapat dibatalkan Admin (status saat ini: ${booking.status}).`,
        409,
      );
    }
    if (!reason.trim() || reason.trim().length < 4) {
      throw new BookingValidationError('Alasan pembatalan wajib diisi.', 400);
    }

    const oldStatus = booking.status;
    booking.status = 'CANCELLED';
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();

    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: 'CANCEL_BOOKING',
      oldStatus,
      newStatus: 'CANCELLED',
      actorRole: 'ADMIN',
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title,
    });

    this.persist();
    return { ...booking };
  }

  public adminEscalateCancel(
    bookingId: string,
    actorName: string,
    reason: string,
  ): BookingRecord {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);

    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError('Data pemesanan tidak ditemukan.', 404);
    }
    if (booking.status !== 'CONFIRMED') {
      throw new BookingValidationError(
        `Eskalasi pimpinan hanya berlaku untuk jadwal berstatus CONFIRMED (status saat ini: ${booking.status}).`,
        409,
      );
    }
    if (!reason.trim() || reason.trim().length < 5) {
      throw new BookingValidationError(
        'Alasan eskalasi pimpinan wajib diisi secara jelas (minimal 5 karakter).',
        400,
      );
    }

    const oldStatus = booking.status;
    booking.status = 'CANCELLED_BY_ESCALATION';
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();

    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: 'ESCALATE_CANCEL',
      oldStatus,
      newStatus: 'CANCELLED_BY_ESCALATION',
      actorRole: 'ADMIN',
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title,
    });

    this.persist();
    return { ...booking };
  }

  public getSanitizedScheduleContext(date: string, resourceType: ResourceType) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const cfg = this.state.config;

    const sanitizeBookings = (d: string, r: ResourceType) => {
      const summary = computeDayAvailability(d, r, this.state.bookings, cfg, nowMs);
      return {
        date: d,
        resourceType: r,
        occupancyPercent: summary.occupancyPercent,
        isFull: summary.isFull,
        freeSlots: summary.slots
          .filter((s) => !s.isBreakBlocked && !s.isFullyOccupied)
          .map((s) => ({
            startTime: s.startTime,
            endTime: s.endTime,
            availableAccounts: s.availableAccountIds,
          })),
        occupiedSlots: summary.slots
          .filter((s) => !s.isBreakBlocked && s.occupiedAccounts.length > 0)
          .map((s) => ({
            startTime: s.startTime,
            endTime: s.endTime,
            statuses: s.occupiedAccounts.map((o) => ({
              accountId: o.accountId,
              status: o.booking.status,
              unit: o.booking.requesterUnit,
            })),
          })),
      };
    };

    return {
      operatingHours: `${String(cfg.openHour).padStart(2, '0')}:00–${String(cfg.closeHour).padStart(2, '0')}:00 WIB`,
      breakBlocked: `${cfg.breakStart}–${cfg.breakEnd} WIB`,
      zoomInternalCount: cfg.zoomInternalCount,
      fullThresholdPercent: cfg.fullThresholdPercent,
      selectedDay: sanitizeBookings(date, resourceType),
      sameDayZoomInternal: sanitizeBookings(date, 'ZOOM_INTERNAL'),
      sameDayPaidZoom: sanitizeBookings(date, 'ZOOM_BERBAYAR'),
    };
  }
}

export class BookingValidationError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}
