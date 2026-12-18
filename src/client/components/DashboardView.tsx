import { useEffect, useMemo, useState } from 'react';
import { Building2, Search, Video } from 'lucide-react';
import { fetchBookings } from '../api';
import { formatWibDateShort } from '../../shared/schedule';
import type { AppConfig, BookingRecord, UserRole } from '../../shared/types';
import { StatusTag } from './StatusTag';

interface DashboardViewProps {
  role: UserRole;
  adminToken: string | null;
  config: AppConfig;
  refreshTick: number;
  onGoToBooking: () => void;
}

type DashboardTab = 'RUANG_RAPAT' | 'RAPAT_ZOOM';
type StatusFilter = 'OCCUPIED_ACTIVE' | 'PENDING' | 'CONFIRMED' | 'ALL';

export function DashboardView({
  role,
  adminToken,
  config,
  refreshTick,
  onGoToBooking,
}: DashboardViewProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('RUANG_RAPAT');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('OCCUPIED_ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchBookings(adminToken)
      .then((rows) => {
        if (!active) return;
        setBookings(rows);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat data dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [adminToken, refreshTick]);

  // Dashboard excludes ZOOM_BERBAYAR; shows Ruang Rapat & Akun Zoom Kantor (CONFIRMED + PENDING)
  const tabBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (activeTab === 'RUANG_RAPAT') {
        return b.resourceType === 'RUANG_RAPAT';
      }
      return b.resourceType === 'ZOOM_INTERNAL';
    });
  }, [bookings, activeTab]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabBookings.filter((b) => {
      if (statusFilter === 'OCCUPIED_ACTIVE') {
        if (b.status !== 'CONFIRMED' && b.status !== 'PENDING') return false;
      } else if (statusFilter === 'CONFIRMED') {
        if (b.status !== 'CONFIRMED') return false;
      } else if (statusFilter === 'PENDING') {
        if (b.status !== 'PENDING') return false;
      }

      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.requesterName.toLowerCase().includes(q) ||
        b.requesterUnit.toLowerCase().includes(q) ||
        b.resourceLabel.toLowerCase().includes(q) ||
        b.date.includes(q)
      );
    });
  }, [tabBookings, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    const confirmed = tabBookings.filter((b) => b.status === 'CONFIRMED').length;
    const pending = tabBookings.filter((b) => b.status === 'PENDING').length;
    const closed = tabBookings.filter(
      (b) =>
        b.status === 'EXPIRED' ||
        b.status === 'REJECTED' ||
        b.status === 'CANCELLED' ||
        b.status === 'CANCELLED_BY_ESCALATION',
    ).length;
    return { confirmed, pending, activeTotal: confirmed + pending, closed };
  }, [tabBookings]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Dashboard Jadwal Ruang Rapat &amp; Rapat Zoom
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Menampilkan jadwal berstatus Disetujui (CONFIRMED) dan Menunggu Approval (PENDING).
              {role === 'USER'
                ? ' Mode User: nomor WA dan judul sensitif disamarkan.'
                : ' Mode Admin: seluruh detail pemohon ditampilkan.'}
            </p>
          </div>

          <div
            className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg self-start"
            role="tablist"
            aria-label="Tab Sumber Daya Dashboard"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'RUANG_RAPAT'}
              onClick={() => setActiveTab('RUANG_RAPAT')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'RUANG_RAPAT'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ruang Rapat</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'RAPAT_ZOOM'}
              onClick={() => setActiveTab('RAPAT_ZOOM')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'RAPAT_ZOOM'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Rapat Zoom</span>
            </button>
          </div>
        </div>

        {/* Fixed Zoom info bar on Rapat Zoom tab */}
        {activeTab === 'RAPAT_ZOOM' && (
          <div className="border border-slate-200 bg-slate-50 rounded-md px-4 py-2.5 text-xs text-slate-700 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
            <span className="font-sans font-semibold text-slate-900">
              Akun Zoom Kantor (Tetap):
            </span>
            <span>Link: {config.zoomInternalLink}</span>
            <span>Meeting ID: {config.zoomInternalMeetingId}</span>
            <span>Passcode: {config.zoomInternalPasscode}</span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200">
          <div>
            <div className="text-xs text-slate-500">Total Jadwal Aktif</div>
            <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
              {counts.activeTotal}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Disetujui (CONFIRMED)</div>
            <div className="text-xl font-semibold text-emerald-700 font-mono tabular-nums mt-0.5">
              {counts.confirmed}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Menunggu Approval (PENDING)</div>
            <div className="text-xl font-semibold text-blue-700 font-mono tabular-nums mt-0.5">
              {counts.pending}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Ditolak / Dibatalkan</div>
            <div className="text-xl font-semibold text-slate-700 font-mono tabular-nums mt-0.5">
              {counts.closed}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                { id: 'OCCUPIED_ACTIVE', label: 'Aktif (Disetujui & Pending)' },
                { id: 'PENDING', label: 'PENDING' },
                { id: 'CONFIRMED', label: 'CONFIRMED' },
                { id: 'ALL', label: 'Semua Riwayat' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari unit, tanggal, atau agenda..."
              className="w-full pl-9 pr-3 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border-b border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              Tidak ada jadwal yang sesuai filter pada tab{' '}
              {activeTab === 'RUANG_RAPAT' ? 'Ruang Rapat' : 'Rapat Zoom'}.
            </p>
            <button
              type="button"
              onClick={onGoToBooking}
              className="px-4 py-2 rounded-md bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors"
            >
              Ajukan Peminjaman
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal &amp; Jam (WIB)</th>
                  <th className="py-3 px-4 whitespace-nowrap">
                    {activeTab === 'RUANG_RAPAT' ? 'Ruangan' : 'Akun Zoom Kantor'}
                  </th>
                  <th className="py-3 px-4">Agenda &amp; Peminjam</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  {role === 'ADMIN' && (
                    <th className="py-3 px-4 whitespace-nowrap">Kontak (Admin)</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredBookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 align-top whitespace-nowrap">
                      <div className="font-semibold text-slate-900 tabular-nums">
                        {formatWibDateShort(b.date)}
                      </div>
                      <div className="font-mono text-slate-600 tabular-nums mt-0.5">
                        {b.startTime}–{b.endTime} WIB
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                        {b.id}
                      </div>
                    </td>
                    <td className="py-3 px-4 align-top whitespace-nowrap">
                      <div className="font-medium text-slate-900">
                        {b.resourceLabel}
                      </div>
                      {activeTab === 'RAPAT_ZOOM' && (
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          ID: {config.zoomInternalMeetingId}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top max-w-md">
                      <div className="font-medium text-slate-900">{b.title}</div>
                      <div className="text-slate-600 mt-0.5">
                        {b.requesterName} · {b.requesterUnit} · {b.meetingType}
                      </div>
                      {b.statusReason && (
                        <div className="text-[11px] text-slate-500 mt-1">
                          Keterangan: {b.statusReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top whitespace-nowrap">
                      <StatusTag status={b.status} />
                    </td>
                    {role === 'ADMIN' && (
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-800">
                          WA: {b.requesterWhatsapp || '-'}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
