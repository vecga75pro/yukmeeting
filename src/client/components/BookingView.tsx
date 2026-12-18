import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Copy,
  ExternalLink,
  Laptop,
  Lock,
  Sparkles,
  Video,
} from 'lucide-react';
import {
  fetchDayAvailability,
  fetchRangeAvailability,
  submitBooking,
} from '../api';
import {
  addDaysWib,
  formatWibDateLong,
  formatWibDateShort,
  formatWibDateTime,
  getResourceAccounts,
  intervalsOverlap,
  minutesToTime,
  timeToMinutes,
  toWibDateString,
} from '../../shared/schedule';
import type {
  AiAlternativeOption,
  AppConfig,
  BookingRecord,
  DayAvailabilitySummary,
  ResourceType,
} from '../../shared/types';
import { AiConciergePanel } from './AiConciergePanel';
import { StatusTag } from './StatusTag';

interface BookingViewProps {
  adminToken: string | null;
  config: AppConfig;
  refreshTick: number;
  onBookingCreated: () => void;
  onGoToDashboard: () => void;
}

function getRemainingMinutes(expiresAtIso?: string | null): number | null {
  if (!expiresAtIso) return null;
  const diff = new Date(expiresAtIso).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 60000));
}

export function BookingView({
  adminToken,
  config,
  refreshTick,
  onBookingCreated,
  onGoToDashboard,
}: BookingViewProps) {
  const todayWib = useMemo(() => toWibDateString(new Date()), []);
  const calendarDates = useMemo(
    () => Array.from({ length: 10 }, (_, idx) => addDaysWib(todayWib, idx)),
    [todayWib],
  );

  const [resourceType, setResourceType] = useState<ResourceType>('RUANG_RAPAT');
  const [paidZoomUnlocked, setPaidZoomUnlocked] = useState<boolean>(false);
  const [selectedDate, setSelectedDate] = useState<string>(todayWib);
  const [rangeSummaries, setRangeSummaries] = useState<DayAvailabilitySummary[]>([]);
  const [dayAvailability, setDayAvailability] = useState<DayAvailabilitySummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Form states
  const [startTime, setStartTime] = useState<string>('10:00');
  const [durationHours, setDurationHours] = useState<number>(1);
  const [preferredAccountId, setPreferredAccountId] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [meetingType, setMeetingType] = useState<string>('Rapat Internal');
  const [isSensitive, setIsSensitive] = useState<boolean>(false);
  const [requesterName, setRequesterName] = useState<string>('');
  const [requesterUnit, setRequesterUnit] = useState<string>('');
  const [requesterWhatsapp, setRequesterWhatsapp] = useState<string>('');
  const [paymentNote, setPaymentNote] = useState<string>('');

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    booking: BookingRecord;
    whatsappUrl?: string;
  } | null>(null);
  const [copiedZoomInfo, setCopiedZoomInfo] = useState<boolean>(false);

  const [aiOpen, setAiOpen] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFetchError(null);

    Promise.all([
      fetchRangeAvailability(calendarDates, resourceType, adminToken),
      fetchDayAvailability(selectedDate, resourceType, adminToken),
    ])
      .then(([rangeRes, dayRes]) => {
        if (!active) return;
        setRangeSummaries(rangeRes);
        setDayAvailability(dayRes.availability);
      })
      .catch((err) => {
        if (!active) return;
        setFetchError(err instanceof Error ? err.message : 'Gagal memuat ketersediaan jadwal.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [calendarDates, selectedDate, resourceType, adminToken, refreshTick]);

  const endTime = useMemo(() => {
    const startMins = timeToMinutes(startTime);
    return minutesToTime(startMins + durationHours * 60);
  }, [startTime, durationHours]);

  const validationState = useMemo(() => {
    const startMins = timeToMinutes(startTime);
    const endMins = timeToMinutes(endTime);
    const openMins = config.openHour * 60;
    const closeMins = config.closeHour * 60;
    const breakStartMins = timeToMinutes(config.breakStart);
    const breakEndMins = timeToMinutes(config.breakEnd);

    const isFull = Boolean(dayAvailability?.isFull);
    const hitsBreak = intervalsOverlap(startMins, endMins, breakStartMins, breakEndMins);
    const outOfHours = startMins < openMins || endMins > closeMins;

    let hasConflict = false;
    if (dayAvailability) {
      const overlappingSlots = dayAvailability.slots.filter((slot) => {
        const sStart = timeToMinutes(slot.startTime);
        const sEnd = timeToMinutes(slot.endTime);
        return intervalsOverlap(startMins, endMins, sStart, sEnd);
      });

      if (preferredAccountId) {
        const accountBlocked = overlappingSlots.some(
          (slot) =>
            slot.isBreakBlocked ||
            !slot.availableAccountIds.includes(preferredAccountId),
        );
        if (accountBlocked) hasConflict = true;
      } else {
        const accounts = getResourceAccounts(resourceType, config);
        const anyAccountFree = accounts.some((acc) =>
          overlappingSlots.every(
            (slot) =>
              !slot.isBreakBlocked && slot.availableAccountIds.includes(acc.id),
          ),
        );
        if (!anyAccountFree) hasConflict = true;
      }
    }

    let isFragmented = false;
    if (dayAvailability && !isFull && durationHours > 1) {
      const accounts = getResourceAccounts(resourceType, config);
      const activeSlots = dayAvailability.slots;
      let foundContiguous = false;

      for (const acc of accounts) {
        for (let i = 0; i <= activeSlots.length - durationHours; i++) {
          const windowSlots = activeSlots.slice(i, i + durationHours);
          const contiguous = windowSlots.every((slot, idx) => {
            if (slot.isBreakBlocked || !slot.availableAccountIds.includes(acc.id)) {
              return false;
            }
            if (idx === 0) return true;
            return (
              timeToMinutes(slot.startTime) ===
              timeToMinutes(windowSlots[idx - 1].endTime)
            );
          });
          if (contiguous) {
            foundContiguous = true;
            break;
          }
        }
        if (foundContiguous) break;
      }

      if (!foundContiguous) isFragmented = true;
    }

    const aiEligible = isFull || hasConflict || isFragmented || hitsBreak || outOfHours;

    let aiTriggerReason = '';
    if (isFull) {
      aiTriggerReason = `Tanggal mencapai >= ${config.fullThresholdPercent}% kapasitas aktif (PENUH)`;
    } else if (hitsBreak) {
      aiTriggerReason = `Rentang waktu beririsan dengan jeda istirahat ${config.breakStart}–${config.breakEnd} WIB`;
    } else if (hasConflict) {
      aiTriggerReason =
        resourceType === 'ZOOM_INTERNAL'
          ? `Akun Zoom Kantor pada ${startTime}–${endTime} WIB tidak tersedia (Anda dapat meminta saran jam lain atau jalur Zoom Berbayar)`
          : `Slot ${startTime}–${endTime} WIB bentrok dengan jadwal aktif`;
    } else if (isFragmented) {
      aiTriggerReason = `Sisa jam kosong terpecah (tidak ada blok kontinu ${durationHours} jam)`;
    } else if (outOfHours) {
      aiTriggerReason = `Jam berada di luar jam operasional kantor`;
    }

    return {
      isFull,
      hitsBreak,
      outOfHours,
      hasConflict,
      isFragmented,
      aiEligible,
      aiTriggerReason,
    };
  }, [dayAvailability, startTime, endTime, durationHours, preferredAccountId, resourceType, config]);

  const activeStartOptions = useMemo(() => {
    if (!dayAvailability) return [];
    return dayAvailability.slots.filter((s) => !s.isBreakBlocked);
  }, [dayAvailability]);

  const accounts = useMemo(
    () => getResourceAccounts(resourceType, config),
    [resourceType, config],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setCreatedResult(null);

    if (validationState.isFull) {
      setSubmitError(
        'Tanggal berstatus PENUH. Pemesanan langsung dinonaktifkan; silakan gunakan Saran Alternatif AI.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitBooking({
        resourceType,
        resourceAccountId: preferredAccountId || undefined,
        date: selectedDate,
        startTime,
        endTime,
        title,
        meetingType,
        isSensitive,
        requesterName,
        requesterUnit,
        requesterWhatsapp,
        paymentNote: resourceType === 'ZOOM_BERBAYAR' ? paymentNote : undefined,
      });
      setCreatedResult(res);
      setTitle('');
      setPaymentNote('');
      if (resourceType === 'ZOOM_BERBAYAR') {
        setPaidZoomUnlocked(false);
        setResourceType('ZOOM_INTERNAL');
      }
      onBookingCreated();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Pengajuan gagal diproses.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplyAiOption = (opt: AiAlternativeOption) => {
    if (opt.suggestedResourceType === 'ZOOM_BERBAYAR') {
      setPaidZoomUnlocked(true);
      setResourceType('ZOOM_BERBAYAR');
      setPreferredAccountId('');
    } else if (opt.suggestedResourceType) {
      setPaidZoomUnlocked(false);
      setResourceType(opt.suggestedResourceType);
      setPreferredAccountId('');
    }
    if (opt.suggestedDate) {
      setSelectedDate(opt.suggestedDate);
    }
    if (opt.suggestedStartTime && opt.suggestedEndTime) {
      setStartTime(opt.suggestedStartTime);
      const mins =
        timeToMinutes(opt.suggestedEndTime) - timeToMinutes(opt.suggestedStartTime);
      if (mins >= 60 && mins % 60 === 0) {
        setDurationHours(Math.min(4, mins / 60));
      }
    }
    setSubmitError(null);
  };

  const handleCopyFixedZoom = async () => {
    const text = [
      'Link Zoom Kantor BTP Surabaya:',
      `Link: ${config.zoomInternalLink}`,
      `Meeting ID: ${config.zoomInternalMeetingId}`,
      `Passcode: ${config.zoomInternalPasscode}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedZoomInfo(true);
      setTimeout(() => setCopiedZoomInfo(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const regularResourceTabs: Array<{
    id: ResourceType;
    title: string;
    subtitle: string;
    Icon: typeof Building2;
  }> = [
    {
      id: 'RUANG_RAPAT',
      title: 'Ruang Rapat Fisik',
      subtitle: '1 Ruang Utama BTP Surabaya',
      Icon: Building2,
    },
    {
      id: 'ZOOM_INTERNAL',
      title: 'Akun Zoom Kantor',
      subtitle: `${config.zoomInternalCount} Akun Tetap · Link & Meeting ID Sama`,
      Icon: Video,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Resource Selector */}
      <section aria-label="Pilih Sumber Daya">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {regularResourceTabs.map((tab) => {
            const active = resourceType === tab.id;
            const Icon = tab.Icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPaidZoomUnlocked(false);
                  setResourceType(tab.id);
                  setPreferredAccountId('');
                  setSubmitError(null);
                  setCreatedResult(null);
                }}
                className={`text-left p-4 rounded-lg border transition-colors flex items-start gap-3 ${
                  active
                    ? 'bg-blue-50/70 border-blue-700 text-slate-900'
                    : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                }`}
              >
                <div
                  className={`p-2 rounded-md border shrink-0 ${
                    active
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {tab.title}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5 truncate">
                    {tab.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Fixed Zoom Kantor Info Banner */}
        {resourceType === 'ZOOM_INTERNAL' && (
          <div className="mt-3 bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-700 space-y-0.5">
              <div className="font-semibold text-slate-900">
                Informasi Tetap Akun Zoom Kantor (Berlaku Setelah Approval Admin)
              </div>
              <div className="font-mono tabular-nums text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                <span>Link: {config.zoomInternalLink}</span>
                <span>Meeting ID: {config.zoomInternalMeetingId}</span>
                <span>Passcode: {config.zoomInternalPasscode}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyFixedZoom}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
            >
              {copiedZoomInfo ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Link &amp; ID</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Active Paid Zoom AI-Unlocked Banner */}
        {paidZoomUnlocked && resourceType === 'ZOOM_BERBAYAR' && (
          <div className="mt-3 bg-amber-50 border border-amber-300 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <Laptop className="w-4 h-4 mt-0.5 shrink-0 text-amber-800" />
              <div>
                <p className="font-semibold">
                  Jalur Zoom Berbayar (Ad-Hoc) — Diaktifkan dari Rekomendasi Agen AI
                </p>
                <p className="text-amber-900 mt-0.5">
                  Pengajuan ini akan disimpan sebagai PENDING_HOLD (1 jam) untuk diverifikasi Admin via WhatsApp.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPaidZoomUnlocked(false);
                setResourceType('ZOOM_INTERNAL');
              }}
              className="px-3 py-1.5 rounded border border-amber-300 bg-white hover:bg-amber-100 text-xs font-medium text-amber-900 whitespace-nowrap shrink-0"
            >
              Batal &amp; Kembali ke Zoom Kantor
            </button>
          </div>
        )}
      </section>

      {/* Availability Calendar Strip */}
      <section
        aria-label="Kalender Ketersediaan"
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Kalender Ketersediaan 10 Hari Kedepan (WIB)</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Ambang tanggal PENUH: okupansi aktif ≥ {config.fullThresholdPercent}%
              (tidak termasuk jeda {config.breakStart}–{config.breakEnd} WIB).
            </p>
          </div>
          {dayAvailability && (
            <div className="text-xs font-mono tabular-nums text-slate-700">
              Terpilih: {formatWibDateShort(selectedDate)} · Okupansi{' '}
              <span className="font-semibold">{dayAvailability.occupancyPercent}%</span> (
              {dayAvailability.occupiedSlotUnits}/{dayAvailability.totalActiveSlots} slot)
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
          {calendarDates.map((d, idx) => {
            const summary = rangeSummaries.find((s) => s.date === d);
            const isSelected = d === selectedDate;
            const isFull = Boolean(summary?.isFull);
            const pct = summary?.occupancyPercent ?? 0;

            return (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setSelectedDate(d);
                  setSubmitError(null);
                  setCreatedResult(null);
                }}
                className={`p-2.5 rounded-md border text-left transition-colors flex flex-col justify-between gap-1.5 ${
                  isSelected
                    ? isFull
                      ? 'border-red-600 bg-red-50'
                      : 'border-blue-700 bg-blue-50/70'
                    : isFull
                    ? 'border-red-200 bg-red-50/40 hover:border-red-300'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-slate-500">
                    {idx === 0 ? 'Hari Ini' : idx === 1 ? 'Besok' : formatWibDateShort(d).split(' ')[0]}
                  </span>
                  {isFull && (
                    <span className="text-[10px] font-semibold text-red-700 bg-red-100 border border-red-200 rounded px-1 py-0.2">
                      PENUH
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-900 tabular-nums">
                  {formatWibDateShort(d).replace(/\s\d{4}$/, '')}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-600">
                  {summary ? `${pct}% terisi` : 'Memuat...'}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {fetchError && (
        <div className="border border-red-200 bg-red-50 rounded-md p-4 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      {/* Main 2-column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Slot Grid */}
        <section
          aria-label="Daftar Slot Waktu WIB"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Jadwal Slot · {formatWibDateLong(selectedDate)}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Klik slot untuk memilih jam. Jeda {config.breakStart}–{config.breakEnd} WIB diblokir sistem.
              </p>
            </div>
            {validationState.isFull && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded px-2.5 py-1 whitespace-nowrap shrink-0">
                <Lock className="w-3.5 h-3.5" />
                <span>Tanggal PENUH ({dayAvailability?.occupancyPercent}%)</span>
              </div>
            )}
          </div>

          {validationState.isFull && (
            <div className="px-5 py-3 bg-red-50 border-b border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-red-800">
                Kapasitas aktif pada tanggal ini mencapai ≥ {config.fullThresholdPercent}%.
                Klik pemesanan langsung dinonaktifkan.
              </p>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-700 text-white text-xs font-medium hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Minta Saran Alternatif AI</span>
              </button>
            </div>
          )}

          <div className="divide-y divide-slate-200">
            {loading && !dayAvailability ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-14 rounded bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : (
              dayAvailability?.slots.map((slot) => {
                if (slot.isBreakBlocked) {
                  return (
                    <div
                      key={slot.label}
                      className="px-5 py-3.5 bg-slate-100/80 flex items-center justify-between gap-4 text-slate-600"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 w-28 shrink-0">
                          {slot.label} WIB
                        </span>
                        <div className="flex items-center gap-2 text-xs">
                          <Coffee className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>
                            Beririsan Jeda Istirahat ({config.breakStart}–{config.breakEnd} WIB · Buffer 30 menit) — Diblokir &amp; Dikecualikan dari Kapasitas Aktif
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                        Non-Aktif
                      </span>
                    </div>
                  );
                }

                const isSelectedSlot = intervalsOverlap(
                  timeToMinutes(slot.startTime),
                  timeToMinutes(slot.endTime),
                  timeToMinutes(startTime),
                  timeToMinutes(endTime),
                );

                return (
                  <div
                    key={slot.label}
                    onClick={() => {
                      if (!validationState.isFull) {
                        setStartTime(slot.startTime);
                        setDurationHours(1);
                        setSubmitError(null);
                      }
                    }}
                    className={`px-5 py-3.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      validationState.isFull
                        ? 'cursor-not-allowed opacity-90'
                        : 'cursor-pointer hover:bg-slate-50'
                    } ${isSelectedSlot ? 'bg-blue-50/50' : 'bg-white'}`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 w-28 pt-0.5 shrink-0">
                        {slot.label} WIB
                      </span>
                      <div className="min-w-0 space-y-1.5">
                        {slot.occupiedAccounts.length === 0 ? (
                          <div className="text-xs font-medium text-emerald-700">
                            {resourceType === 'RUANG_RAPAT'
                              ? 'Tersedia'
                              : `Tersedia (${slot.availableAccountIds.length} akun tersedia)`}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {slot.occupiedAccounts.map((occ) => {
                              const rem = getRemainingMinutes(occ.booking.expiresAtIso);
                              return (
                                <div
                                  key={occ.accountId}
                                  className="text-xs text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-1"
                                >
                                  <StatusTag status={occ.booking.status} compact />
                                  {resourceType !== 'RUANG_RAPAT' && (
                                    <>
                                      <span className="font-medium text-slate-900">
                                        {occ.accountLabel}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  )}
                                  <span className="truncate max-w-xs font-medium text-slate-800">
                                    {occ.booking.title}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-slate-500">
                                    {occ.booking.requesterName} ({occ.booking.requesterUnit})
                                  </span>
                                  {occ.booking.status === 'PENDING_HOLD' && rem !== null && (
                                    <span className="font-mono tabular-nums text-amber-800">
                                      · Sisa hold {rem} mnt
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                            {resourceType !== 'RUANG_RAPAT' &&
                              slot.availableAccountIds.length > 0 && (
                                <div className="text-xs font-medium text-emerald-700">
                                  Tersedia ({slot.availableAccountIds.length} akun tersedia)
                                </div>
                              )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-2">
                      {!slot.isFullyOccupied && !validationState.isFull ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setStartTime(slot.startTime);
                            setDurationHours(1);
                          }}
                          className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap"
                        >
                          Pilih Jam
                        </button>
                      ) : (
                        <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                          {validationState.isFull ? 'Terkunci (PENUH)' : 'Terisi'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Quick Booking Form */}
        <section
          aria-label="Form Pengajuan Peminjaman"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Form Pengajuan Peminjaman
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Pengajuan Ruang Rapat &amp; Zoom Kantor berstatus PENDING hingga disetujui Admin.
            </p>
          </div>

          {createdResult && (
            <div className="border border-blue-200 bg-blue-50 rounded-md p-4 space-y-2.5">
              <div className="flex items-start gap-2 text-blue-900">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">
                    {createdResult.booking.status === 'PENDING_HOLD'
                      ? 'Hold 1 Jam Disimpan (PENDING_HOLD)'
                      : 'Pengajuan Berhasil Dikirim (Status: PENDING)'}
                  </p>
                  <p className="text-xs text-blue-800 mt-0.5 font-mono tabular-nums">
                    ID: {createdResult.booking.id} · {createdResult.booking.date}{' '}
                    ({createdResult.booking.startTime}–{createdResult.booking.endTime} WIB)
                  </p>
                </div>
              </div>

              {createdResult.booking.status === 'PENDING' && (
                <div className="text-xs text-blue-900 space-y-2">
                  <p>
                    Permintaan Anda sudah tercatat dengan status <strong>PENDING</strong> dan
                    tampil di Dashboard. Admin akan menyetujui (CONFIRMED) atau membatalkan
                    permintaan ini.
                  </p>
                  <button
                    type="button"
                    onClick={onGoToDashboard}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-700 text-white font-medium hover:bg-blue-800 transition-colors"
                  >
                    <span>Pantau Status di Dashboard</span>
                  </button>
                </div>
              )}

              {createdResult.booking.status === 'PENDING_HOLD' && (
                <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-3 space-y-2">
                  <p>
                    Data telah disimpan ke server hingga{' '}
                    <span className="font-mono font-semibold tabular-nums">
                      {createdResult.booking.expiresAtIso
                        ? formatWibDateTime(createdResult.booking.expiresAtIso)
                        : '1 jam'}
                    </span>
                    . Admin akan memverifikasi pengajuan ini.
                  </p>
                  {createdResult.whatsappUrl && (
                    <a
                      href={createdResult.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-emerald-700 text-white font-medium hover:bg-emerald-800 transition-colors"
                    >
                      <span>Buka WhatsApp Admin (wa.me)</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {submitError && (
            <div className="border border-red-200 bg-red-50 rounded-md p-3.5 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Contextual Alert + Guardrailed AI Concierge Trigger */}
          {validationState.aiEligible ? (
            <div className="border border-amber-200 bg-amber-50 rounded-md p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 text-amber-900">
                <Clock className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold">Slot Tidak Tersedia / Kendala Jadwal</p>
                  <p>{validationState.aiTriggerReason}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Minta Saran Alternatif AI (Termasuk Opsi Zoom Berbayar)</span>
              </button>
            </div>
          ) : (
            <div className="border border-slate-200 bg-slate-50 rounded-md px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600">
                Saran Alternatif AI &amp; jalur Zoom Berbayar aktif saat jam yang dipilih tidak tersedia.
              </span>
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 bg-slate-100 text-slate-400 text-xs font-medium cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Saran AI</span>
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jam Mulai (WIB)
                </label>
                <select
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  disabled={validationState.isFull}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                >
                  {activeStartOptions.map((s) => (
                    <option key={s.startTime} value={s.startTime}>
                      {s.startTime} WIB
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Durasi (Kelipatan 60 mnt)
                </label>
                <select
                  value={durationHours}
                  onChange={(e) => setDurationHours(Number(e.target.value))}
                  disabled={validationState.isFull}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                >
                  <option value={1}>60 Menit ({startTime}–{minutesToTime(timeToMinutes(startTime) + 60)})</option>
                  <option value={2}>120 Menit ({startTime}–{minutesToTime(timeToMinutes(startTime) + 120)})</option>
                  <option value={3}>180 Menit ({startTime}–{minutesToTime(timeToMinutes(startTime) + 180)})</option>
                </select>
              </div>
            </div>

            {resourceType === 'ZOOM_INTERNAL' && config.zoomInternalCount > 1 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih Akun Zoom Kantor
                </label>
                <select
                  value={preferredAccountId}
                  onChange={(e) => setPreferredAccountId(e.target.value)}
                  disabled={validationState.isFull}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                >
                  <option value="">Otomatis pilih akun yang tersedia</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Judul / Agenda Rapat
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={validationState.isFull}
                placeholder="Contoh: Koordinasi Teknis Keselamatan Perkeretaapian"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jenis Rapat
                </label>
                <select
                  value={meetingType}
                  onChange={(e) => setMeetingType(e.target.value)}
                  disabled={validationState.isFull}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                >
                  <option value="Rapat Internal">Rapat Internal</option>
                  <option value="Rapat Eksternal / Tamu">Rapat Eksternal / Tamu</option>
                  <option value="Koordinasi Pimpinan">Koordinasi Pimpinan</option>
                </select>
              </div>
              <div className="flex items-end pb-1.5">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSensitive}
                    onChange={(e) => setIsSensitive(e.target.checked)}
                    disabled={validationState.isFull}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Tandai agenda sensitif (samarkan judul)</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Pemohon
                </label>
                <input
                  type="text"
                  required
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  disabled={validationState.isFull}
                  placeholder="Nama lengkap & gelar"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Seksi / Unit Kerja
                </label>
                <input
                  type="text"
                  required
                  value={requesterUnit}
                  onChange={(e) => setRequesterUnit(e.target.value)}
                  disabled={validationState.isFull}
                  placeholder="Contoh: Seksi Prasarana"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nomor WhatsApp Pemohon (Khusus Admin)
              </label>
              <input
                type="tel"
                required
                value={requesterWhatsapp}
                onChange={(e) => setRequesterWhatsapp(e.target.value)}
                disabled={validationState.isFull}
                placeholder="0812xxxxxxxx"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
              />
            </div>

            {resourceType === 'ZOOM_BERBAYAR' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Pembayaran / Kode Anggaran (Khusus Admin)
                </label>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  disabled={validationState.isFull}
                  placeholder="Contoh: RAB Kegiatan MAK 524111 / Siap transfer via Admin"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || validationState.isFull}
              className="w-full py-2.5 px-4 rounded-md bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed"
            >
              {submitting
                ? 'Memvalidasi & Menyimpan...'
                : resourceType === 'ZOOM_BERBAYAR'
                ? 'Simpan Hold 1 Jam & Siapkan WhatsApp Admin'
                : 'Kirim Pengajuan (Status PENDING)'}
            </button>
          </form>
        </section>
      </div>

      <AiConciergePanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        triggerReason={validationState.aiTriggerReason || 'Permintaan pengecekan alternatif jadwal'}
        date={selectedDate}
        resourceType={resourceType}
        requestedStartTime={startTime}
        requestedEndTime={endTime}
        durationMinutes={durationHours * 60}
        meetingType={meetingType}
        requesterUnit={requesterUnit || 'Pegawai BTP Surabaya'}
        onApplyOption={handleApplyAiOption}
      />
    </div>
  );
}
