import type {
  AdminSessionInfo,
  AiConciergeResponse,
  AppConfig,
  AuditLogRecord,
  BookingRecord,
  CreateBookingPayload,
  DayAvailabilitySummary,
  ResourceType,
} from '../shared/types';

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Permintaan gagal (${res.status})`);
  }
  return data as T;
}

function adminHeaders(token?: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (token) {
    headers['x-admin-token'] = token;
  }
  return headers;
}

// --- Admin Auth ---
export async function loginAdmin(
  username: string,
  password: string,
): Promise<{ token: string; admin: AdminSessionInfo }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return parseJson(res);
}

export async function logoutAdmin(token: string | null): Promise<void> {
  if (!token) return;
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: adminHeaders(token),
  }).catch(() => {});
}

export async function checkAdminSession(
  token: string | null,
): Promise<{ authenticated: boolean; admin: AdminSessionInfo | null }> {
  if (!token) return { authenticated: false, admin: null };
  const res = await fetch('/api/auth/session', {
    headers: adminHeaders(token),
  });
  return parseJson(res);
}

export async function updateAdminCredentials(
  token: string,
  payload: {
    currentPassword: string;
    newUsername?: string;
    newPassword?: string;
    newDisplayName?: string;
  },
): Promise<{ admin: AdminSessionInfo; token: string }> {
  const res = await fetch('/api/auth/credentials', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...adminHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  return parseJson<{ admin: AdminSessionInfo; token: string }>(res);
}

// --- Config ---
export async function fetchConfig(): Promise<AppConfig> {
  const res = await fetch('/api/config');
  const data = await parseJson<{ config: AppConfig }>(res);
  return data.config;
}

export async function updateAdminConfig(
  token: string,
  patch: Partial<AppConfig>,
): Promise<AppConfig> {
  const res = await fetch('/api/config', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...adminHeaders(token),
    },
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ config: AppConfig }>(res);
  return data.config;
}

// --- Availability & Bookings ---
export async function fetchDayAvailability(
  date: string,
  resourceType: ResourceType,
  adminToken: string | null,
): Promise<{ availability: DayAvailabilitySummary; config: AppConfig }> {
  const params = new URLSearchParams({ date, resourceType });
  const res = await fetch(`/api/availability?${params.toString()}`, {
    headers: adminHeaders(adminToken),
  });
  return parseJson(res);
}

export async function fetchRangeAvailability(
  dates: string[],
  resourceType: ResourceType,
  adminToken: string | null,
): Promise<DayAvailabilitySummary[]> {
  const params = new URLSearchParams({
    dates: dates.join(','),
    resourceType,
  });
  const res = await fetch(`/api/availability/range?${params.toString()}`, {
    headers: adminHeaders(adminToken),
  });
  const data = await parseJson<{ summaries: DayAvailabilitySummary[] }>(res);
  return data.summaries;
}

export async function fetchBookings(
  adminToken: string | null,
): Promise<BookingRecord[]> {
  const res = await fetch('/api/bookings', {
    headers: adminHeaders(adminToken),
  });
  const data = await parseJson<{ bookings: BookingRecord[] }>(res);
  return data.bookings;
}

export async function submitBooking(
  payload: CreateBookingPayload,
): Promise<{ booking: BookingRecord; whatsappUrl?: string }> {
  const res = await fetch('/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

// --- Admin Approval, Reject, Cancel, Escalate ---
export async function approveBooking(
  id: string,
  token: string,
  reason: string,
  actorName: string,
): Promise<BookingRecord> {
  const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...adminHeaders(token),
    },
    body: JSON.stringify({ reason, actorName }),
  });
  const data = await parseJson<{ booking: BookingRecord }>(res);
  return data.booking;
}

export async function confirmPaidZoom(
  id: string,
  token: string,
  reason: string,
  actorName: string,
): Promise<BookingRecord> {
  const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...adminHeaders(token),
    },
    body: JSON.stringify({ reason, actorName }),
  });
  const data = await parseJson<{ booking: BookingRecord }>(res);
  return data.booking;
}

export async function rejectBookingOrHold(
  id: string,
  token: string,
  reason: string,
  actorName: string,
): Promise<BookingRecord> {
  const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...adminHeaders(token),
    },
    body: JSON.stringify({ reason, actorName }),
  });
  const data = await parseJson<{ booking: BookingRecord }>(res);
  return data.booking;
}

export async function cancelBooking(
  id: string,
  token: string,
  reason: string,
  actorName: string,
): Promise<BookingRecord> {
  const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...adminHeaders(token),
    },
    body: JSON.stringify({ reason, actorName }),
  });
  const data = await parseJson<{ booking: BookingRecord }>(res);
  return data.booking;
}

export async function escalateCancelBooking(
  id: string,
  token: string,
  reason: string,
  actorName: string,
): Promise<BookingRecord> {
  const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/escalate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...adminHeaders(token),
    },
    body: JSON.stringify({ reason, actorName }),
  });
  const data = await parseJson<{ booking: BookingRecord }>(res);
  return data.booking;
}

export async function fetchAuditLogs(token: string): Promise<AuditLogRecord[]> {
  const res = await fetch('/api/audit-logs', {
    headers: adminHeaders(token),
  });
  const data = await parseJson<{ logs: AuditLogRecord[] }>(res);
  return data.logs;
}

export async function resetDemoData(): Promise<void> {
  const res = await fetch('/api/demo/reset', { method: 'POST' });
  await parseJson<{ ok: boolean }>(res);
}

export async function askAiConcierge(payload: {
  date: string;
  resourceType: ResourceType;
  requestedStartTime: string;
  requestedEndTime: string;
  durationMinutes: number;
  meetingType: string;
  meetingTitle?: string;
  requesterUnit?: string;
  userQuestion?: string;
}): Promise<AiConciergeResponse> {
  const res = await fetch('/api/ai-concierge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}
