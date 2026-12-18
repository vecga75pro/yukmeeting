import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarPlus,
  LayoutDashboard,
  Lock,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { loginAdmin } from '../api';
import type { AdminSessionInfo, AppConfig } from '../../shared/types';

interface LandingPageProps {
  config: AppConfig;
  onEnterAsUser: (view: 'BOOKING' | 'DASHBOARD') => void;
  onAdminLoginSuccess: (token: string, admin: AdminSessionInfo) => void;
}

export function LandingPage({
  config,
  onEnterAsUser,
  onAdminLoginSuccess,
}: LandingPageProps) {
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await loginAdmin(username, password);
      onAdminLoginSuccess(res.token, res.admin);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal masuk ke akun Admin.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between gap-8">
        <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          BTP Surabaya
        </div>
        <div className="hidden sm:flex items-center gap-4 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
          <span>
            Jam Operasional {String(config.openHour).padStart(2, '0')}:00–
            {String(config.closeHour).padStart(2, '0')}:00 WIB
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Istirahat {config.breakStart}–{config.breakEnd} WIB
          </span>
        </div>
      </header>

      {/* Main Hero & 2 Menu Options */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Institutional Intro */}
          <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-lg p-8 space-y-8">
            <div className="space-y-4">
              <div className="text-xs font-semibold text-blue-800">
                Balai Teknik Perkeretaapian Kelas I Surabaya
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight text-balance">
                Aplikasi Booking Ruang Rapat &amp; Akun Zoom Kantor
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Sistem peminjaman terpusat untuk 1 ruang rapat fisik dan 1 akun
                Zoom kantor dengan validasi anti-bentrok otomatis, persetujuan
                Admin Kerumahtanggaan, serta saran alternatif AI saat jadwal
                padat.
              </p>
            </div>

            <div className="border-t border-slate-200 pt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-700">
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-blue-700 shrink-0" />
                  <span>1 Ruang Rapat Fisik</span>
                </div>
                <p className="text-slate-600">
                  Slot kelipatan 60 menit dengan pemblokiran otomatis jeda
                  istirahat {config.breakStart}–{config.breakEnd} WIB.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-blue-700 shrink-0" />
                  <span>1 Akun Zoom Kantor</span>
                </div>
                <p className="text-slate-600">
                  Link, Meeting ID, dan Passcode tetap; status pengajuan
                  menunggu approval Admin sebelum disetujui.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Two Entry Options */}
          <div className="lg:col-span-6 flex flex-col gap-4 justify-center">
            {/* Option 1: Pinjam Ruang Rapat & Akun Zoom (User Biasa) */}
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500">
                    Menu 1 · Pegawai / Pemohon
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Pinjam Ruang Rapat &amp; Akun Zoom
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Cek kalender ketersediaan, lihat jadwal terpakai atau
                    berstatus PENDING di Dashboard, dan ajukan peminjaman ruang
                    rapat atau akun Zoom kantor.
                  </p>
                </div>
                <div className="p-2.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 shrink-0">
                  <CalendarPlus className="w-5 h-5" />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onEnterAsUser('BOOKING')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap"
                >
                  <span>Pinjam Ruang &amp; Zoom</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onEnterAsUser('DASHBOARD')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  <span>Lihat Dashboard Jadwal</span>
                </button>
              </div>
            </div>

            {/* Option 2: Login Admin (Khusus 1 Admin) */}
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500">
                    Menu 2 · Khusus Admin Tunggal
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Login Admin Kerumahtanggaan
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Approval atau pembatalan permintaan ruang rapat &amp; akun
                    Zoom kantor, verifikasi Zoom berbayar, pengaturan link/ID
                    Zoom, ubah username/password, dan log audit.
                  </p>
                </div>
                <div className="p-2.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
              </div>

              {!showAdminLogin ? (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdminLogin(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Login Admin</span>
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleLoginSubmit}
                  className="border-t border-slate-200 pt-4 space-y-3"
                >
                  {error && (
                    <div className="border border-red-200 bg-red-50 rounded-md p-3 text-xs text-red-800 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Username Admin
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Masukkan username"
                        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Password
                      </label>
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan password"
                        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAdminLogin(false);
                          setError(null);
                        }}
                        className="px-3 py-2 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className="px-4 py-2 rounded-md bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors disabled:opacity-50"
                      >
                        {loading ? 'Memeriksa...' : 'Masuk ke Panel Admin'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white px-6 py-3 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>Balai Teknik Perkeretaapian Kelas I Surabaya</span>
        <span>Sistem Internal Peminjaman Ruang Rapat &amp; Akun Zoom Kantor</span>
      </footer>
    </div>
  );
}
