import crypto from 'crypto';
import {
  addDaysWib,
  timeToMinutes,
  toWibDateString,
  toWibIsoString,
} from '../shared/schedule';
import type { AppConfig, AuditLogRecord, BookingRecord } from '../shared/types';

export interface AdminAccountRecord {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  displayName: string;
  credVersion: number;
}

export interface DatabaseState {
  schemaVersion: number;
  sessionSecret: string;
  adminAccount: AdminAccountRecord;
  config: AppConfig;
  bookings: BookingRecord[];
  auditLogs: AuditLogRecord[];
}

export function hashPassword(password: string, salt?: string): {
  salt: string;
  hash: string;
} {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { salt: usedSalt, hash: derived };
}

export function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string,
): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function createSeedState(
  config: AppConfig,
  nowMs: number = Date.now(),
  existingAdmin?: AdminAccountRecord,
): DatabaseState {
  const today = toWibDateString(new Date(nowMs));
  const tomorrow = addDaysWib(today, 1);
  const dayAfter = addDaysWib(today, 2);
  const yesterday = addDaysWib(today, -1);

  const created12MinAgo = new Date(nowMs - 12 * 60 * 1000).toISOString();
  const expires48MinLater = new Date(nowMs + 48 * 60 * 1000).toISOString();
  const createdYesterday = new Date(nowMs - 26 * 60 * 60 * 1000).toISOString();
  const expiredYesterday = new Date(nowMs - 25 * 60 * 60 * 1000).toISOString();

  const defaultCreds = hashPassword(process.env.ADMIN_INITIAL_PASSWORD || '1234');
  const adminAccount: AdminAccountRecord = existingAdmin || {
    username: process.env.ADMIN_INITIAL_USERNAME || 'admin',
    passwordSalt: defaultCreds.salt,
    passwordHash: defaultCreds.hash,
    displayName: 'Admin Kerumahtanggaan BTP Surabaya',
    credVersion: 1,
  };

  const makeBooking = (
    partial: Omit<
      BookingRecord,
      'startAtIso' | 'endAtIso' | 'durationMinutes' | 'updatedAtIso'
    >,
  ): BookingRecord => {
    const durationMinutes =
      timeToMinutes(partial.endTime) - timeToMinutes(partial.startTime);
    return {
      ...partial,
      startAtIso: toWibIsoString(partial.date, partial.startTime),
      endAtIso: toWibIsoString(partial.date, partial.endTime),
      durationMinutes,
      updatedAtIso: partial.createdAtIso,
    };
  };

  const bookings: BookingRecord[] = [
    // Skenario 1 (Hari Ini): Ruang Rapat sebagian terisi (09:00-10:00 CONFIRMED, 10:00-11:00 kosong)
    makeBooking({
      id: 'BKG-2026-001',
      resourceType: 'RUANG_RAPAT',
      resourceAccountId: 'RUANG-UTAMA',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      date: today,
      startTime: '09:00',
      endTime: '10:00',
      title: 'Rapat Evaluasi Prasarana Lintas Barat',
      meetingType: 'Rapat Internal',
      isSensitive: false,
      requesterName: 'Ir. Hendra Wijaya',
      requesterUnit: 'Seksi Prasarana Perkeretaapian',
      requesterWhatsapp: '6281234001101',
      status: 'CONFIRMED',
      statusReason: 'Disetujui Admin Kerumahtanggaan',
      createdAtIso: createdYesterday,
      expiresAtIso: null,
    }),
    makeBooking({
      id: 'BKG-2026-002',
      resourceType: 'RUANG_RAPAT',
      resourceAccountId: 'RUANG-UTAMA',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      date: today,
      startTime: '13:00',
      endTime: '14:00',
      title: 'Pembahasan Anggaran Pengamanan Aset Strategis',
      meetingType: 'Koordinasi Pimpinan',
      isSensitive: true,
      requesterName: 'Dra. Ratna Kusuma',
      requesterUnit: 'Subbagian Tata Usaha',
      requesterWhatsapp: '6281234001102',
      status: 'CONFIRMED',
      statusReason: 'Disetujui Admin Kerumahtanggaan',
      createdAtIso: createdYesterday,
      expiresAtIso: null,
    }),
    // Ruang Rapat PENDING hari ini (menunggu approval Admin)
    makeBooking({
      id: 'BKG-2026-009',
      resourceType: 'RUANG_RAPAT',
      resourceAccountId: 'RUANG-UTAMA',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      date: today,
      startTime: '15:00',
      endTime: '16:00',
      title: 'Rapat Koordinasi Penertiban Jalur Kereta Api',
      meetingType: 'Rapat Internal',
      isSensitive: false,
      requesterName: 'Andi Pratama, S.T.',
      requesterUnit: 'Seksi Prasarana Perkeretaapian',
      requesterWhatsapp: '6281234567001',
      status: 'PENDING',
      statusReason: 'Menunggu persetujuan Admin',
      createdAtIso: created12MinAgo,
      expiresAtIso: null,
    }),

    // Akun Zoom Kantor hari ini: 1 CONFIRMED & 1 PENDING
    makeBooking({
      id: 'BKG-2026-003',
      resourceType: 'ZOOM_INTERNAL',
      resourceAccountId: 'ZOOM-1',
      resourceLabel: 'Akun Zoom Kantor BTP Surabaya',
      date: today,
      startTime: '09:00',
      endTime: '11:00',
      title: 'Sosialisasi Keselamatan Perlintasan Sebidang',
      meetingType: 'Rapat Eksternal / Tamu',
      isSensitive: false,
      requesterName: 'Budi Santoso, S.T.',
      requesterUnit: 'Seksi Lalu Lintas & Angkutan KA',
      requesterWhatsapp: '6281234001103',
      status: 'CONFIRMED',
      statusReason: 'Disetujui Admin Kerumahtanggaan',
      createdAtIso: createdYesterday,
      expiresAtIso: null,
    }),
    makeBooking({
      id: 'BKG-2026-010',
      resourceType: 'ZOOM_INTERNAL',
      resourceAccountId: 'ZOOM-1',
      resourceLabel: 'Akun Zoom Kantor BTP Surabaya',
      date: today,
      startTime: '15:00',
      endTime: '16:00',
      title: 'Paparan Progres Pembangunan Jalur Ganda',
      meetingType: 'Rapat Internal',
      isSensitive: false,
      requesterName: 'Rizky Hidayat, S.T.',
      requesterUnit: 'Pokja Perencanaan Teknis',
      requesterWhatsapp: '6281234001199',
      status: 'PENDING',
      statusReason: 'Menunggu persetujuan Admin',
      createdAtIso: created12MinAgo,
      expiresAtIso: null,
    }),

    // Skenario C (Hari Ini): Zoom Berbayar PENDING_HOLD aktif (menunggu verifikasi Admin)
    makeBooking({
      id: 'BKG-2026-004',
      resourceType: 'ZOOM_BERBAYAR',
      resourceAccountId: 'ZOOM-BERBAYAR',
      resourceLabel: 'Jalur Zoom Berbayar (Ad-Hoc)',
      date: today,
      startTime: '14:00',
      endTime: '16:00',
      title: 'FGD Sinkronisasi Jalur Ganda Mojokerto - Kertosono (150 Peserta)',
      meetingType: 'Rapat Eksternal / Tamu',
      isSensitive: false,
      requesterName: 'Nadia Permata, M.T.',
      requesterUnit: 'Pokja Perencanaan Teknis',
      requesterWhatsapp: '6281398765432',
      paymentNote: 'RAB Kegiatan Kode MAK 524111 — Bukti pengajuan dikirim via WA Admin',
      status: 'PENDING_HOLD',
      statusReason: 'Menunggu verifikasi pembayaran Zoom berbayar oleh Admin (hold 1 jam)',
      createdAtIso: created12MinAgo,
      expiresAtIso: expires48MinLater,
    }),

    // Skenario 2 (Besok): Ruang Rapat PENUH >= 80% (6 dari 7 slot aktif terisi = 85.7%)
    makeBooking({
      id: 'BKG-2026-005',
      resourceType: 'RUANG_RAPAT',
      resourceAccountId: 'RUANG-UTAMA',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      date: tomorrow,
      startTime: '08:00',
      endTime: '11:00',
      title: 'Rapat Pleno Pengadaan Barang & Jasa TA Berjalan',
      meetingType: 'Rapat Internal',
      isSensitive: false,
      requesterName: 'Ahmad Fauzi, S.E.',
      requesterUnit: 'Unit Layanan Pengadaan',
      requesterWhatsapp: '6281234001104',
      status: 'CONFIRMED',
      statusReason: 'Disetujui Admin Kerumahtanggaan',
      createdAtIso: createdYesterday,
      expiresAtIso: null,
    }),
    makeBooking({
      id: 'BKG-2026-006',
      resourceType: 'RUANG_RAPAT',
      resourceAccountId: 'RUANG-UTAMA',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      date: tomorrow,
      startTime: '13:00',
      endTime: '16:00',
      title: 'Rapat Koordinasi Eksternal Dishub Provinsi & PT KAI Daop 8',
      meetingType: 'Rapat Eksternal / Tamu',
      isSensitive: false,
      requesterName: 'Dimas Prasetyo, S.Si.T.',
      requesterUnit: 'Seksi Lalu Lintas & Sarana',
      requesterWhatsapp: '6281234001105',
      status: 'CONFIRMED',
      statusReason: 'Disetujui Admin Kerumahtanggaan',
      createdAtIso: createdYesterday,
      expiresAtIso: null,
    }),

    // Besok: Akun Zoom Kantor terisi sebagian
    makeBooking({
      id: 'BKG-2026-007',
      resourceType: 'ZOOM_INTERNAL',
      resourceAccountId: 'ZOOM-1',
      resourceLabel: 'Akun Zoom Kantor BTP Surabaya',
      date: tomorrow,
      startTime: '09:00',
      endTime: '11:00',
      title: 'Monitoring Harian Operasional Stasiun',
      meetingType: 'Rapat Internal',
      isSensitive: false,
      requesterName: 'Rina Marlina',
      requesterUnit: 'Seksi Prasarana Perkeretaapian',
      requesterWhatsapp: '6281234001106',
      status: 'CONFIRMED',
      statusReason: 'Disetujui Admin Kerumahtanggaan',
      createdAtIso: createdYesterday,
      expiresAtIso: null,
    }),

    // Lusa: Jadwal lega untuk saran pindah hari
    makeBooking({
      id: 'BKG-2026-008',
      resourceType: 'RUANG_RAPAT',
      resourceAccountId: 'RUANG-UTAMA',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      date: dayAfter,
      startTime: '09:00',
      endTime: '10:00',
      title: 'Briefing Pagi Tim Kerumahtanggaan',
      meetingType: 'Rapat Internal',
      isSensitive: false,
      requesterName: 'Siti Aminah',
      requesterUnit: 'Subbagian Tata Usaha',
      requesterWhatsapp: '6281234001107',
      status: 'CONFIRMED',
      statusReason: 'Disetujui Admin Kerumahtanggaan',
      createdAtIso: createdYesterday,
      expiresAtIso: null,
    }),

    // Riwayat EXPIRED kemarin (menunjukkan auto-release)
    makeBooking({
      id: 'BKG-2026-000',
      resourceType: 'ZOOM_BERBAYAR',
      resourceAccountId: 'ZOOM-BERBAYAR',
      resourceLabel: 'Jalur Zoom Berbayar (Ad-Hoc)',
      date: yesterday,
      startTime: '14:00',
      endTime: '15:00',
      title: 'Webinar Teknis Persinyalan Elektrik',
      meetingType: 'Rapat Eksternal / Tamu',
      isSensitive: false,
      requesterName: 'Bagus Prakoso',
      requesterUnit: 'Seksi Prasarana Perkeretaapian',
      requesterWhatsapp: '6281234001108',
      paymentNote: 'Belum melampirkan konfirmasi pembayaran hingga batas waktu',
      status: 'EXPIRED',
      statusReason: 'Dilepas otomatis setelah melewati batas hold 1 jam tanpa konfirmasi Admin',
      createdAtIso: createdYesterday,
      expiresAtIso: expiredYesterday,
    }),
  ];

  const auditLogs: AuditLogRecord[] = [
    {
      id: 'AUD-1001',
      bookingId: 'BKG-2026-000',
      timestampIso: createdYesterday,
      action: 'CREATE_HOLD',
      oldStatus: 'NONE',
      newStatus: 'PENDING_HOLD',
      actorRole: 'USER',
      actorName: 'Bagus Prakoso (Seksi Prasarana)',
      reason: 'Pengajuan Zoom berbayar (hold sementara 1 jam)',
      resourceLabel: 'Jalur Zoom Berbayar (Ad-Hoc)',
      meetingSummary: 'Webinar Teknis Persinyalan Elektrik',
    },
    {
      id: 'AUD-1002',
      bookingId: 'BKG-2026-000',
      timestampIso: expiredYesterday,
      action: 'AUTO_EXPIRE',
      oldStatus: 'PENDING_HOLD',
      newStatus: 'EXPIRED',
      actorRole: 'SISTEM',
      actorName: 'Auto-Release Server',
      reason: 'Melewati expires_at (1 jam) tanpa verifikasi Admin; slot kembali tersedia',
      resourceLabel: 'Jalur Zoom Berbayar (Ad-Hoc)',
      meetingSummary: 'Webinar Teknis Persinyalan Elektrik',
    },
    {
      id: 'AUD-1003',
      bookingId: 'BKG-2026-001',
      timestampIso: createdYesterday,
      action: 'APPROVE_BOOKING',
      oldStatus: 'PENDING',
      newStatus: 'CONFIRMED',
      actorRole: 'ADMIN',
      actorName: 'Admin Kerumahtanggaan',
      reason: 'Permintaan ruang rapat disetujui Admin',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      meetingSummary: 'Rapat Evaluasi Prasarana Lintas Barat',
    },
    {
      id: 'AUD-1004',
      bookingId: 'BKG-2026-009',
      timestampIso: created12MinAgo,
      action: 'CREATE_BOOKING',
      oldStatus: 'NONE',
      newStatus: 'PENDING',
      actorRole: 'USER',
      actorName: 'Andi Pratama, S.T. (Seksi Prasarana)',
      reason: 'Pengajuan peminjaman ruang rapat menunggu persetujuan Admin',
      resourceLabel: 'Ruang Rapat Utama BTP Surabaya',
      meetingSummary: 'Rapat Koordinasi Penertiban Jalur Kereta Api',
    },
    {
      id: 'AUD-1005',
      bookingId: 'BKG-2026-010',
      timestampIso: created12MinAgo,
      action: 'CREATE_BOOKING',
      oldStatus: 'NONE',
      newStatus: 'PENDING',
      actorRole: 'USER',
      actorName: 'Rizky Hidayat, S.T. (Pokja Perencanaan)',
      reason: 'Pengajuan akun Zoom kantor menunggu persetujuan Admin',
      resourceLabel: 'Akun Zoom Kantor BTP Surabaya',
      meetingSummary: 'Paparan Progres Pembangunan Jalur Ganda',
    },
    {
      id: 'AUD-1006',
      bookingId: 'BKG-2026-004',
      timestampIso: created12MinAgo,
      action: 'CREATE_HOLD',
      oldStatus: 'NONE',
      newStatus: 'PENDING_HOLD',
      actorRole: 'USER',
      actorName: 'Nadia Permata, M.T. (Pokja Perencanaan)',
      reason: 'Pengajuan Zoom berbayar; slot ditahan 1 jam menunggu verifikasi WA Admin',
      resourceLabel: 'Jalur Zoom Berbayar (Ad-Hoc)',
      meetingSummary: 'FGD Sinkronisasi Jalur Ganda Mojokerto - Kertosono (150 Peserta)',
    },
  ];

  return {
    schemaVersion: 4,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    adminAccount,
    config: { ...config },
    bookings,
    auditLogs,
  };
}
