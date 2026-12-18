import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  LayoutDashboard,
  LogOut,
  Menu,
  RotateCcw,
  Shield,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import {
  checkAdminSession,
  fetchConfig,
  logoutAdmin,
  resetDemoData,
} from './client/api';
import { AdminPanelView } from './client/components/AdminPanelView';
import { BookingView } from './client/components/BookingView';
import { DashboardView } from './client/components/DashboardView';
import { LandingPage } from './client/components/LandingPage';
import { DEFAULT_CONFIG, formatWibDateLong } from './shared/schedule';
import type { AdminSessionInfo, AppConfig, UserRole } from './shared/types';

type NavView = 'BOOKING' | 'DASHBOARD' | 'ADMIN';

const ADMIN_TOKEN_STORAGE_KEY = 'btp_sby_admin_token';

export default function App() {
  const [showLanding, setShowLanding] = useState<boolean>(true);
  const [activeView, setActiveView] = useState<NavView>('BOOKING');
  const [adminToken, setAdminToken] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [adminInfo, setAdminInfo] = useState<AdminSessionInfo | null>(null);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);
  const [wibTimeLabel, setWibTimeLabel] = useState<string>('');

  const role: UserRole = adminToken && adminInfo ? 'ADMIN' : 'USER';

  useEffect(() => {
    fetchConfig()
      .then((cfg) => setConfig(cfg))
      .catch(() => {});
  }, [refreshTick]);

  // Verify stored admin token on mount
  useEffect(() => {
    if (!adminToken) return;
    checkAdminSession(adminToken)
      .then((res) => {
        if (res.authenticated && res.admin) {
          setAdminInfo(res.admin);
        } else {
          setAdminToken(null);
          setAdminInfo(null);
          try {
            sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        setAdminToken(null);
        setAdminInfo(null);
      });
  }, [adminToken]);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const dateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
      const timeStr = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(now);
      setWibTimeLabel(`${formatWibDateLong(dateStr)} · ${timeStr} WIB`);
    };
    updateClock();
    const timer = setInterval(updateClock, 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setRefreshTick((t) => t + 1);
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const handleEnterAsUser = (targetView: 'BOOKING' | 'DASHBOARD') => {
    setActiveView(targetView);
    setShowLanding(false);
  };

  const handleAdminLoginSuccess = (token: string, info: AdminSessionInfo) => {
    setAdminToken(token);
    setAdminInfo(info);
    try {
      sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token);
    } catch {
      // ignore
    }
    setActiveView('ADMIN');
    setShowLanding(false);
    setRefreshTick((t) => t + 1);
  };

  const handleLogoutAdmin = async () => {
    await logoutAdmin(adminToken);
    setAdminToken(null);
    setAdminInfo(null);
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
    setActiveView('BOOKING');
    setShowLanding(true);
    setRefreshTick((t) => t + 1);
  };

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      await resetDemoData();
      setRefreshTick((t) => t + 1);
    } finally {
      setResetting(false);
    }
  };

  if (showLanding) {
    return (
      <LandingPage
        config={config}
        onEnterAsUser={handleEnterAsUser}
        onAdminLoginSuccess={handleAdminLoginSuccess}
      />
    );
  }

  const viewTitle: Record<NavView, string> = {
    BOOKING: 'Peminjaman Ruang Rapat & Akun Zoom Kantor',
    DASHBOARD: 'Dashboard Jadwal Ruang Rapat & Rapat Zoom',
    ADMIN: 'Panel Admin — Approval, Pengaturan Zoom & Log Audit',
  };

  const navItems: Array<{
    id: NavView;
    label: string;
    Icon: typeof CalendarPlus;
    adminOnly?: boolean;
  }> = [
    { id: 'BOOKING', label: 'Form Peminjaman', Icon: CalendarPlus },
    { id: 'DASHBOARD', label: 'Dashboard Jadwal', Icon: LayoutDashboard },
    { id: 'ADMIN', label: 'Panel Admin', Icon: Shield, adminOnly: true },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="px-5 py-5 border-b border-slate-200">
        <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          BTP Surabaya
        </div>
        <div className="text-xs text-slate-600 mt-0.5 leading-snug">
          Balai Teknik Perkeretaapian Kelas I
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1" aria-label="Navigasi Utama">
        {navItems
          .filter((item) => !item.adminOnly || role === 'ADMIN')
          .map((item) => {
            const active = activeView === item.id;
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-800 border border-blue-200'
                    : 'text-slate-700 hover:bg-slate-100 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
      </nav>

      {/* Active Session Footer */}
      <div className="p-4 border-t border-slate-200 space-y-3 bg-slate-50/60">
        <div className="p-3 rounded-md bg-white border border-slate-200 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            {role === 'ADMIN' ? (
              <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
            ) : (
              <User className="w-4 h-4 text-slate-600 shrink-0" />
            )}
            <span className="truncate">
              {role === 'ADMIN' ? adminInfo?.displayName : 'Pegawai / Peminjam'}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            {role === 'ADMIN' ? `Login: @${adminInfo?.username}` : 'Akses Pengguna Biasa'}
          </div>
        </div>

        <div className="space-y-2">
          {role === 'ADMIN' ? (
            <button
              type="button"
              onClick={handleLogoutAdmin}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-800 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Logout Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowLanding(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-800 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Beranda / Login Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleResetDemo}
            disabled={resetting}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-600 transition-colors disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{resetting ? 'Mengatur Ulang...' : 'Reset Data Simulasi'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <aside className="hidden lg:block w-68 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-3 right-3 p-1.5 rounded text-slate-500 hover:bg-slate-100"
              aria-label="Tutup menu"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-md text-slate-600 hover:bg-slate-100"
              aria-label="Buka navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                {viewTitle[activeView]}
              </h1>
              <div className="text-xs text-slate-500 truncate tabular-nums">
                {wibTimeLabel} ·{' '}
                {role === 'ADMIN' ? `Admin (${adminInfo?.username})` : 'Mode Pegawai'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeView !== 'BOOKING' ? (
              <button
                type="button"
                onClick={() => setActiveView('BOOKING')}
                className="px-3.5 py-2 rounded-md bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                Ajukan Peminjaman
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveView('DASHBOARD')}
                className="px-3.5 py-2 rounded-md border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Buka Dashboard
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeView === 'BOOKING' && (
            <BookingView
              adminToken={adminToken}
              config={config}
              refreshTick={refreshTick}
              onBookingCreated={() => setRefreshTick((t) => t + 1)}
              onGoToDashboard={() => setActiveView('DASHBOARD')}
            />
          )}
          {activeView === 'DASHBOARD' && (
            <DashboardView
              role={role}
              adminToken={adminToken}
              config={config}
              refreshTick={refreshTick}
              onGoToBooking={() => setActiveView('BOOKING')}
            />
          )}
          {activeView === 'ADMIN' && adminToken && adminInfo && (
            <AdminPanelView
              adminToken={adminToken}
              adminInfo={adminInfo}
              config={config}
              refreshTick={refreshTick}
              onDataChanged={(nextConfig) => {
                if (nextConfig) setConfig(nextConfig);
                setRefreshTick((t) => t + 1);
              }}
              onAdminUpdated={(nextInfo, nextToken) => {
                setAdminInfo(nextInfo);
                if (nextToken) {
                  setAdminToken(nextToken);
                  try {
                    sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, nextToken);
                  } catch {
                    // ignore
                  }
                }
              }}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 bg-white px-6 py-3 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            Balai Teknik Perkeretaapian Kelas I Surabaya · Sistem Peminjaman Terpusat
          </span>
          <span className="font-mono tabular-nums">
            Operasional {String(config.openHour).padStart(2, '0')}:00–
            {String(config.closeHour).padStart(2, '0')}:00 WIB · Istirahat{' '}
            {config.breakStart}–{config.breakEnd} WIB
          </span>
        </footer>
      </div>
    </div>
  );
}
