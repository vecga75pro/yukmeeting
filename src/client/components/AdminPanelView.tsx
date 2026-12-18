import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  Settings,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  approveBooking,
  cancelBooking,
  confirmPaidZoom,
  escalateCancelBooking,
  fetchAuditLogs,
  fetchBookings,
  rejectBookingOrHold,
  updateAdminConfig,
  updateAdminCredentials,
} from '../api';
import {
  formatWibDateShort,
  formatWibDateTime,
} from '../../shared/schedule';
import type {
  AdminSessionInfo,
  AppConfig,
  AuditLogRecord,
  BookingRecord,
} from '../../shared/types';
import { StatusTag } from './StatusTag';

interface AdminPanelViewProps {
  adminToken: string;
  adminInfo: AdminSessionInfo;
  config: AppConfig;
  refreshTick: number;
  onDataChanged: (nextConfig?: AppConfig) => void;
  onAdminUpdated: (nextAdmin: AdminSessionInfo, nextToken?: string) => void;
}

export function AdminPanelView({
  adminToken,
  adminInfo,
  config,
  refreshTick,
  onDataChanged,
  onAdminUpdated,
}: AdminPanelViewProps) {
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Action modal state
  const [activeAction, setActiveAction] = useState<{
    booking: BookingRecord;
    mode: 'APPROVE' | 'CONFIRM_PAID' | 'REJECT' | 'CANCEL' | 'ESCALATE';
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actorName, setActorName] = useState(adminInfo.displayName);
  const [actionLoading, setActionLoading] = useState(false);

  // Config editor state
  const [cfgOpenHour, setCfgOpenHour] = useState(config.openHour);
  const [cfgCloseHour, setCfgCloseHour] = useState(config.closeHour);
  const [cfgZoomCount, setCfgZoomCount] = useState(config.zoomInternalCount);
  const [cfgZoomLink, setCfgZoomLink] = useState(config.zoomInternalLink);
  const [cfgZoomId, setCfgZoomId] = useState(config.zoomInternalMeetingId);
  const [cfgZoomPasscode, setCfgZoomPasscode] = useState(config.zoomInternalPasscode);
  const [cfgThreshold, setCfgThreshold] = useState(config.fullThresholdPercent);
  const [cfgWhatsapp, setCfgWhatsapp] = useState(config.adminWhatsapp);
  const [savingConfig, setSavingConfig] = useState(false);

  // Admin account credentials editor state
  const [credUsername, setCredUsername] = useState(adminInfo.username);
  const [credDisplayName, setCredDisplayName] = useState(adminInfo.displayName);
  const [credCurrentPassword, setCredCurrentPassword] = useState('');
  const [credNewPassword, setCredNewPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  useEffect(() => {
    setActorName(adminInfo.displayName);
    setCredUsername(adminInfo.username);
    setCredDisplayName(adminInfo.displayName);
  }, [adminInfo]);

  useEffect(() => {
    setCfgOpenHour(config.openHour);
    setCfgCloseHour(config.closeHour);
    setCfgZoomCount(config.zoomInternalCount);
    setCfgZoomLink(config.zoomInternalLink);
    setCfgZoomId(config.zoomInternalMeetingId);
    setCfgZoomPasscode(config.zoomInternalPasscode);
    setCfgThreshold(config.fullThresholdPercent);
    setCfgWhatsapp(config.adminWhatsapp);
  }, [config]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([fetchBookings(adminToken), fetchAuditLogs(adminToken)])
      .then(([bRows, lRows]) => {
        if (!active) return;
        setBookings(bRows);
        setAuditLogs(lRows);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat panel admin.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [adminToken, refreshTick]);

  const pendingApprovals = useMemo(
    () => bookings.filter((b) => b.status === 'PENDING'),
    [bookings],
  );

  const pendingHolds = useMemo(
    () => bookings.filter((b) => b.status === 'PENDING_HOLD'),
    [bookings],
  );

  const confirmedBookings = useMemo(
    () => bookings.filter((b) => b.status === 'CONFIRMED'),
    [bookings],
  );

  const handleActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAction) return;
    setActionLoading(true);
    setError(null);
    setFeedback(null);

    try {
      const { booking, mode } = activeAction;
      if (mode === 'APPROVE') {
        await approveBooking(
          booking.id,
          adminToken,
          actionReason || 'Disetujui Admin',
          actorName,
        );
        setFeedback(`Permintaan ${booking.id} (${booking.resourceLabel}) disetujui (CONFIRMED).`);
      } else if (mode === 'CONFIRM_PAID') {
        await confirmPaidZoom(booking.id, adminToken, actionReason, actorName);
        setFeedback(`Zoom Berbayar ${booking.id} dikonfirmasi menjadi CONFIRMED.`);
      } else if (mode === 'REJECT') {
        await rejectBookingOrHold(booking.id, adminToken, actionReason, actorName);
        setFeedback(`Pengajuan ${booking.id} ditolak (REJECTED) dan slot dilepas.`);
      } else if (mode === 'CANCEL') {
        await cancelBooking(booking.id, adminToken, actionReason, actorName);
        setFeedback(`Jadwal ${booking.id} dibatalkan (CANCELLED) dan slot kembali tersedia.`);
      } else {
        await escalateCancelBooking(booking.id, adminToken, actionReason, actorName);
        setFeedback(
          `Jadwal ${booking.id} diubah menjadi CANCELLED_BY_ESCALATION dan tercatat di log audit.`,
        );
      }
      setActiveAction(null);
      setActionReason('');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses aksi Admin.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateAdminConfig(adminToken, {
        openHour: cfgOpenHour,
        closeHour: cfgCloseHour,
        zoomInternalCount: cfgZoomCount,
        zoomInternalLink: cfgZoomLink,
        zoomInternalMeetingId: cfgZoomId,
        zoomInternalPasscode: cfgZoomPasscode,
        fullThresholdPercent: cfgThreshold,
        adminWhatsapp: cfgWhatsapp,
      });
      setFeedback('Konfigurasi operasional, link Zoom, Meeting ID, dan Passcode berhasil diperbarui.');
      onDataChanged(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCreds(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await updateAdminCredentials(adminToken, {
        currentPassword: credCurrentPassword,
        newUsername: credUsername,
        newDisplayName: credDisplayName,
        newPassword: credNewPassword || undefined,
      });
      setCredCurrentPassword('');
      setCredNewPassword('');
      setFeedback(
        `Akun Admin diperbarui (username: ${res.admin.username}). Sesi Anda tetap aktif dan perangkat lain perlu login ulang dengan kredensial baru.`,
      );
      onAdminUpdated(res.admin, res.token);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui akun Admin.');
    } finally {
      setSavingCreds(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="border border-emerald-200 bg-emerald-50 rounded-md p-3.5 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="border border-red-200 bg-red-50 rounded-md p-3.5 text-xs text-red-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Action Modal */}
      {activeAction && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleActionSubmit}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-lg p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {activeAction.mode === 'APPROVE' && 'Setujui Permintaan Peminjaman'}
                {activeAction.mode === 'CONFIRM_PAID' && 'Verifikasi & Setujui Zoom Berbayar'}
                {activeAction.mode === 'REJECT' && 'Tolak Permintaan Peminjaman'}
                {activeAction.mode === 'CANCEL' && 'Batalkan Jadwal Peminjaman'}
                {activeAction.mode === 'ESCALATE' &&
                  'Eskalasi Pembatalan Jadwal atas Arahan Pimpinan'}
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                {activeAction.booking.id} · {activeAction.booking.resourceLabel} ·{' '}
                {activeAction.booking.title} ({formatWibDateShort(activeAction.booking.date)}{' '}
                {activeAction.booking.startTime}–{activeAction.booking.endTime} WIB)
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Petugas Admin
              </label>
              <input
                type="text"
                required
                value={actorName}
                onChange={(e) => setActorName(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Alasan / Catatan{' '}
                {activeAction.mode === 'APPROVE' ? '(Opsional)' : 'Wajib'} (Tercatat di Log Audit)
              </label>
              <textarea
                required={activeAction.mode !== 'APPROVE'}
                rows={3}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder={
                  activeAction.mode === 'APPROVE'
                    ? 'Contoh: Jadwal disetujui sesuai ketersediaan.'
                    : activeAction.mode === 'CONFIRM_PAID'
                    ? 'Contoh: Bukti pembayaran/kode MAK terverifikasi via WhatsApp.'
                    : activeAction.mode === 'CANCEL'
                    ? 'Contoh: Pemohon meminta pembatalan / jadwal digeser.'
                    : activeAction.mode === 'REJECT'
                    ? 'Contoh: Pengajuan tidak memenuhi syarat penggunaan.'
                    : 'Contoh: Arahan Kepala Balai untuk rapat mendesak Ditjen Perkeretaapian.'
                }
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setActiveAction(null);
                  setActionReason('');
                }}
                className="px-4 py-2 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={
                  actionLoading ||
                  (activeAction.mode !== 'APPROVE' && !actionReason.trim())
                }
                className={`px-4 py-2 rounded-md text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
                  activeAction.mode === 'APPROVE' || activeAction.mode === 'CONFIRM_PAID'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {actionLoading
                  ? 'Memproses...'
                  : activeAction.mode === 'APPROVE'
                  ? 'Setujui (CONFIRMED)'
                  : activeAction.mode === 'CONFIRM_PAID'
                  ? 'Konfirmasi (CONFIRMED)'
                  : activeAction.mode === 'REJECT'
                  ? 'Tolak (REJECTED)'
                  : activeAction.mode === 'CANCEL'
                  ? 'Batalkan (CANCELLED)'
                  : 'Eksekusi CANCELLED_BY_ESCALATION'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Section 1: Approval Permintaan PENDING (Ruang Rapat & Akun Zoom Kantor) */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Persetujuan Permintaan Ruang Rapat &amp; Akun Zoom Kantor (PENDING)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Setujui (CONFIRMED), tolak (REJECTED), atau batalkan (CANCELLED) pengajuan masuk.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-blue-800 bg-blue-50 border border-blue-200 rounded px-2.5 py-1 whitespace-nowrap shrink-0">
            {pendingApprovals.length} Menunggu Approval
          </span>
        </div>

        {loading ? (
          <div className="p-5 h-24 bg-slate-50 animate-pulse" />
        ) : pendingApprovals.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            Tidak ada permintaan Ruang Rapat atau Akun Zoom Kantor berstatus PENDING saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingApprovals.map((b) => (
              <div
                key={b.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusTag status={b.status} />
                    <span className="font-semibold text-xs text-slate-800">
                      {b.resourceLabel}
                    </span>
                    <span className="font-mono text-xs text-slate-500">· {b.id}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-700">
                      · {formatWibDateShort(b.date)} ({b.startTime}–{b.endTime} WIB)
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">{b.title}</div>
                  <div className="text-xs text-slate-700">
                    Pemohon: {b.requesterName} ({b.requesterUnit}) · No. WA:{' '}
                    <span className="font-mono tabular-nums font-medium">
                      {b.requesterWhatsapp || '-'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveAction({ booking: b, mode: 'APPROVE' })}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Setujui (CONFIRMED)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAction({ booking: b, mode: 'CANCEL' })}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAction({ booking: b, mode: 'REJECT' })}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-red-300 bg-red-50 text-red-800 text-xs font-semibold hover:bg-red-100 transition-colors whitespace-nowrap"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Tolak</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Verifikasi Zoom Berbayar (PENDING_HOLD) */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Antrean Verifikasi Zoom Berbayar (PENDING_HOLD)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Batas penahanan sementara adalah 1 jam sebelum otomatis dilepas menjadi EXPIRED.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1 whitespace-nowrap shrink-0">
            {pendingHolds.length} Antrean Aktif
          </span>
        </div>

        {loading ? (
          <div className="p-5 h-20 bg-slate-50 animate-pulse" />
        ) : pendingHolds.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            Tidak ada pengajuan Zoom berbayar berstatus PENDING_HOLD saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingHolds.map((b) => (
              <div
                key={b.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusTag status={b.status} />
                    <span className="font-mono text-xs text-slate-500">{b.id}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-700">
                      · {formatWibDateShort(b.date)} ({b.startTime}–{b.endTime} WIB)
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">{b.title}</div>
                  <div className="text-xs text-slate-700">
                    Pemohon: {b.requesterName} ({b.requesterUnit}) · No. WA:{' '}
                    <span className="font-mono tabular-nums font-medium">
                      {b.requesterWhatsapp || '-'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    Catatan Bayar: {b.paymentNote || '-'}
                  </div>
                  {b.expiresAtIso && (
                    <div className="text-xs font-mono tabular-nums text-amber-800">
                      Batas Hold (expires_at): {formatWibDateTime(b.expiresAtIso)}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveAction({ booking: b, mode: 'CONFIRM_PAID' })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Setujui (CONFIRMED)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveAction({ booking: b, mode: 'REJECT' })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-red-300 bg-red-50 text-red-800 text-xs font-semibold hover:bg-red-100 transition-colors whitespace-nowrap"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Tolak (REJECTED)</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Jadwal Terkonfirmasi (Cancel & Eskalasi Pimpinan) */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Jadwal Disetujui (CONFIRMED) — Pembatalan &amp; Eskalasi Pimpinan
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Admin dapat membatalkan jadwal (CANCELLED) atau melakukan eskalasi atas arahan pimpinan (CANCELLED_BY_ESCALATION).
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Waktu (WIB)</th>
                <th className="py-3 px-4">Resource</th>
                <th className="py-3 px-4">Agenda &amp; Pemohon (Detail Penuh)</th>
                <th className="py-3 px-4 text-right">Tindakan Admin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {confirmedBookings.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 whitespace-nowrap align-top">
                    <div className="font-semibold text-slate-900 tabular-nums">
                      {formatWibDateShort(b.date)}
                    </div>
                    <div className="font-mono text-slate-600 tabular-nums">
                      {b.startTime}–{b.endTime} WIB
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">{b.id}</div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap align-top font-medium text-slate-800">
                    {b.resourceLabel}
                  </td>
                  <td className="py-3 px-4 align-top">
                    <div className="font-medium text-slate-900">{b.title}</div>
                    <div className="text-slate-600 mt-0.5">
                      {b.requesterName} · {b.requesterUnit} · WA:{' '}
                      <span className="font-mono tabular-nums">
                        {b.requesterWhatsapp || '-'}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveAction({ booking: b, mode: 'CANCEL' })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 text-xs font-medium transition-colors"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveAction({ booking: b, mode: 'ESCALATE' })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-red-300 bg-white text-red-800 hover:bg-red-50 text-xs font-medium transition-colors"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Eskalasi Pimpinan</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4 & 5: Zoom/Operational Config & Admin Credentials */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <Settings className="w-4 h-4 text-slate-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Pengaturan Link, Meeting ID, Passcode Zoom &amp; Operasional
              </h2>
              <p className="text-xs text-slate-600">
                Ubah Link, Meeting ID, dan Passcode Akun Zoom Kantor serta parameter jadwal WIB.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSaveConfig}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Link Zoom Kantor Tetap
              </label>
              <input
                type="text"
                required
                value={cfgZoomLink}
                onChange={(e) => setCfgZoomLink(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Meeting ID Tetap
              </label>
              <input
                type="text"
                required
                value={cfgZoomId}
                onChange={(e) => setCfgZoomId(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Passcode Tetap
              </label>
              <input
                type="text"
                required
                value={cfgZoomPasscode}
                onChange={(e) => setCfgZoomPasscode(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jam Buka (WIB)
              </label>
              <input
                type="number"
                min={6}
                max={11}
                value={cfgOpenHour}
                onChange={(e) => setCfgOpenHour(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jam Tutup (WIB)
              </label>
              <input
                type="number"
                min={13}
                max={21}
                value={cfgCloseHour}
                onChange={(e) => setCfgCloseHour(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ambang PENUH (%)
              </label>
              <input
                type="number"
                min={50}
                max={100}
                value={cfgThreshold}
                onChange={(e) => setCfgThreshold(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                No. WA Admin (628xxx)
              </label>
              <input
                type="text"
                value={cfgWhatsapp}
                onChange={(e) => setCfgWhatsapp(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={savingConfig}
                className="px-4 py-2 rounded-md bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan Zoom & Operasional'}
              </button>
            </div>
          </form>
        </section>

        {/* Section 5: Ubah Username & Password Admin Tunggal */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <KeyRound className="w-4 h-4 text-slate-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Ubah Username &amp; Password Admin
              </h2>
              <p className="text-xs text-slate-600">
                Hanya terdapat 1 akun Admin pada aplikasi ini.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveCredentials} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Tampilan Admin
              </label>
              <input
                type="text"
                required
                value={credDisplayName}
                onChange={(e) => setCredDisplayName(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Username Baru
              </label>
              <input
                type="text"
                required
                value={credUsername}
                onChange={(e) => setCredUsername(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password Baru (kosongkan jika tidak diubah)
              </label>
              <input
                type="password"
                value={credNewPassword}
                onChange={(e) => setCredNewPassword(e.target.value)}
                placeholder="Minimal 4 karakter"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password Saat Ini (Wajib untuk Konfirmasi)
              </label>
              <input
                type="password"
                required
                value={credCurrentPassword}
                onChange={(e) => setCredCurrentPassword(e.target.value)}
                placeholder="Masukkan password saat ini"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingCreds || !credCurrentPassword}
              className="w-full px-4 py-2 rounded-md bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors disabled:opacity-50"
            >
              {savingCreds ? 'Menyimpan...' : 'Simpan Username / Password Admin'}
            </button>
          </form>
        </section>
      </div>

      {/* Section 6: Log Audit */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-slate-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Tabel Log Audit Perubahan Status
            </h2>
            <p className="text-xs text-slate-600">
              Mencatat seluruh approval, pembatalan, auto-release EXPIRED, perubahan
              kredensial, dan eskalasi pimpinan secara kronologis.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">Timestamp (WIB)</th>
                <th className="py-3 px-4 whitespace-nowrap">Aksi &amp; ID</th>
                <th className="py-3 px-4 whitespace-nowrap">Perubahan Status</th>
                <th className="py-3 px-4 whitespace-nowrap">Aktor</th>
                <th className="py-3 px-4">Alasan / Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                    {formatWibDateTime(log.timestampIso)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap align-top">
                    <div className="font-mono font-semibold text-slate-900">
                      {log.action}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {log.bookingId}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap align-top">
                    {log.oldStatus} → <span className="font-semibold">{log.newStatus}</span>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap align-top">
                    <div className="font-medium text-slate-900">{log.actorName}</div>
                    <div className="text-[11px] text-slate-500">Peran: {log.actorRole}</div>
                  </td>
                  <td className="py-3 px-4 align-top text-slate-700 max-w-md">
                    <div>{log.reason}</div>
                    {log.resourceLabel && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {log.resourceLabel} · {log.meetingSummary}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
