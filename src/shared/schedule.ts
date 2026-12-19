import type {
  AppConfig,
  BookingRecord,
  DayAvailabilitySummary,
  ResourceType,
  TimeSlotInfo,
} from './types';

export const DEFAULT_CONFIG: AppConfig = {
  openHour: 8,
  closeHour: 17,
  slotMinutes: 60,
  breakStart: '11:30',
  breakEnd: '12:30',
  fullThresholdPercent: 80,
  zoomInternalCount: 1,
  zoomInternalLink: 'https://zoom.us/j/92549775228',
  zoomInternalMeetingId: '925 4977 5228',
  zoomInternalPasscode: 'BTPSBY2026',
  holdDurationMinutes: 60,
  adminWhatsapp: '6281234567890',
};

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function toWibDateString(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(date);
  } catch {
    return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
}

export function addDaysWib(baseDateStr: string, offsetDays: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + offsetDays, 12, 0, 0);
  return toWibDateString(new Date(utc));
}

export function toWibIsoString(dateStr: string, timeStr: string): string {
  return `${dateStr}T${timeStr}:00+07:00`;
}

export function formatWibDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date) + ' WIB'
  );
}

export function formatWibDateLong(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatWibDateShort(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Overlap formula required by PRD:
 * start_at < existing_end AND end_at > existing_start
 */
export function intervalsOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number,
): boolean {
  return startA < endB && endA > startB;
}

export function getResourceAccounts(
  resourceType: ResourceType,
  config: AppConfig,
): Array<{ id: string; label: string }> {
  if (resourceType === 'RUANG_RAPAT') {
    return [{ id: 'RUANG-UTAMA', label: 'Ruang Rapat Utama BTP Surabaya' }];
  }
  if (resourceType === 'ZOOM_INTERNAL') {
    const count = Math.max(1, Math.min(10, config.zoomInternalCount || 1));
    return Array.from({ length: count }, (_, idx) => ({
      id: `ZOOM-${idx + 1}`,
      label:
        count === 1
          ? 'Akun Zoom Kantor BTP Surabaya'
          : `Akun Zoom Kantor ${idx + 1}`,
    }));
  }
  return [{ id: 'ZOOM-BERBAYAR', label: 'Jalur Zoom Berbayar (Ad-Hoc)' }];
}

export function generateOperatingSlots(config: AppConfig): Array<{
  startTime: string;
  endTime: string;
  isBreakBlocked: boolean;
}> {
  const openMins = config.openHour * 60;
  const closeMins = config.closeHour * 60;
  const step = config.slotMinutes || 60;
  const breakStartMins = timeToMinutes(config.breakStart);
  const breakEndMins = timeToMinutes(config.breakEnd);

  const slots: Array<{
    startTime: string;
    endTime: string;
    isBreakBlocked: boolean;
  }> = [];

  for (let start = openMins; start + step <= closeMins; start += step) {
    const end = start + step;
    const isBreakBlocked = intervalsOverlap(start, end, breakStartMins, breakEndMins);
    slots.push({
      startTime: minutesToTime(start),
      endTime: minutesToTime(end),
      isBreakBlocked,
    });
  }

  return slots;
}

export function isBookingBlocking(booking: BookingRecord, nowMs: number): boolean {
  if (booking.status === 'CONFIRMED' || booking.status === 'PENDING') return true;
  if (booking.status === 'PENDING_HOLD') {
    if (!booking.expiresAtIso) return false;
    return new Date(booking.expiresAtIso).getTime() > nowMs;
  }
  return false;
}

export function computeDayAvailability(
  date: string,
  resourceType: ResourceType,
  bookings: BookingRecord[],
  config: AppConfig,
  nowMs: number = Date.now(),
): DayAvailabilitySummary {
  const rawSlots = generateOperatingSlots(config);
  const activeSlots = rawSlots.filter((s) => !s.isBreakBlocked);
  const accounts = getResourceAccounts(resourceType, config);

  const dayBookings = bookings.filter(
    (b) => b.date === date && b.resourceType === resourceType && isBookingBlocking(b, nowMs),
  );

  let occupiedSlotUnits = 0;
  let confirmedUnits = 0;
  let pendingHoldUnits = 0;

  const slotInfos: TimeSlotInfo[] = rawSlots.map((slot) => {
    const slotStart = timeToMinutes(slot.startTime);
    const slotEnd = timeToMinutes(slot.endTime);

    const occupiedAccounts: TimeSlotInfo['occupiedAccounts'] = [];
    const availableAccountIds: string[] = [];

    for (const acc of accounts) {
      const match = dayBookings.find((b) => {
        if (b.resourceAccountId !== acc.id) return false;
        const bStart = timeToMinutes(b.startTime);
        const bEnd = timeToMinutes(b.endTime);
        return intervalsOverlap(slotStart, slotEnd, bStart, bEnd);
      });

      if (match) {
        occupiedAccounts.push({
          accountId: acc.id,
          accountLabel: acc.label,
          booking: match,
        });
        if (!slot.isBreakBlocked) {
          occupiedSlotUnits += 1;
          if (match.status === 'CONFIRMED') confirmedUnits += 1;
          if (match.status === 'PENDING_HOLD') pendingHoldUnits += 1;
        }
      } else if (!slot.isBreakBlocked) {
        availableAccountIds.push(acc.id);
      }
    }

    return {
      startTime: slot.startTime,
      endTime: slot.endTime,
      label: `${slot.startTime}–${slot.endTime}`,
      isBreakBlocked: slot.isBreakBlocked,
      occupiedAccounts,
      availableAccountIds,
      isFullyOccupied: slot.isBreakBlocked || availableAccountIds.length === 0,
    };
  });

  const totalCapacityUnits = activeSlots.length * accounts.length;
  const occupancyRatio =
    totalCapacityUnits > 0 ? occupiedSlotUnits / totalCapacityUnits : 0;
  const occupancyPercent = Math.round(occupancyRatio * 100);
  const isFull = occupancyPercent >= (config.fullThresholdPercent || 80);

  return {
    date,
    resourceType,
    totalActiveSlots: totalCapacityUnits,
    occupiedSlotUnits,
    confirmedUnits,
    pendingHoldUnits,
    occupancyRatio,
    occupancyPercent,
    isFull,
    slots: slotInfos,
  };
}

export function buildWhatsappDeepLink(
  booking: BookingRecord,
  adminWhatsapp: string,
): string {
  const cleanPhone = adminWhatsapp.replace(/[^\d]/g, '') || '6281234567890';
  const expiresLabel = booking.expiresAtIso
    ? formatWibDateTime(booking.expiresAtIso)
    : '1 jam sejak pengajuan';

  const lines = [
    'Yth. Admin Kerumahtanggaan BTP Surabaya,',
    '',
    'Mohon verifikasi pengajuan *Zoom Berbayar (PENDING_HOLD 1 Jam)*:',
    `• ID Pengajuan: ${booking.id}`,
    `• Pemohon: ${booking.requesterName} (${booking.requesterUnit})`,
    `• No. WA Pemohon: ${booking.requesterWhatsapp || '-'}`,
    `• Tanggal: ${formatWibDateLong(booking.date)}`,
    `• Jam (WIB): ${booking.startTime}–${booking.endTime} WIB`,
    `• Jenis/Agenda: ${booking.meetingType} — ${booking.title}`,
    `• Batas Hold: ${expiresLabel}`,
    `• Catatan Pembayaran: ${booking.paymentNote || 'Menunggu konfirmasi bukti/kode anggaran'}`,
    '',
    'Mohon konfirmasi CONFIRMED / REJECTED pada Panel Admin sebelum batas waktu berakhir. Terima kasih.',
  ];

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
}
