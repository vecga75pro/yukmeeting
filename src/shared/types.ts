export type UserRole = 'USER' | 'ADMIN';

export type ResourceType = 'RUANG_RAPAT' | 'ZOOM_INTERNAL' | 'ZOOM_BERBAYAR';

export type BookingStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PENDING_HOLD'
  | 'EXPIRED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'CANCELLED_BY_ESCALATION';

export type AuditAction =
  | 'CREATE_BOOKING'
  | 'CREATE_HOLD'
  | 'APPROVE_BOOKING'
  | 'REJECT_BOOKING'
  | 'CONFIRM_HOLD'
  | 'REJECT_HOLD'
  | 'CANCEL_BOOKING'
  | 'ESCALATE_CANCEL'
  | 'AUTO_EXPIRE'
  | 'UPDATE_CONFIG'
  | 'UPDATE_ADMIN_ACCOUNT';

export interface AppConfig {
  openHour: number; // e.g. 8 (08:00 WIB)
  closeHour: number; // e.g. 17 (17:00 WIB)
  slotMinutes: number; // 60
  breakStart: string; // '11:30'
  breakEnd: string; // '12:30'
  fullThresholdPercent: number; // 80
  zoomInternalCount: number; // default 1
  zoomInternalLink: string;
  zoomInternalMeetingId: string;
  zoomInternalPasscode: string;
  holdDurationMinutes: number; // 60 (1 jam)
  adminWhatsapp: string; // e.g. '6281234567890'
}

export interface DemoUserProfile {
  role: UserRole;
  name: string;
  unit: string;
  whatsapp: string;
  label: string;
  description: string;
}

export interface AdminSessionInfo {
  username: string;
  displayName: string;
}

export interface BookingRecord {
  id: string;
  resourceType: ResourceType;
  resourceAccountId: string; // 'RUANG-UTAMA' | 'ZOOM-1' | 'ZOOM-2' | ... | 'ZOOM-BERBAYAR'
  resourceLabel: string;
  date: string; // YYYY-MM-DD in WIB
  startTime: string; // HH:mm in WIB
  endTime: string; // HH:mm in WIB
  startAtIso: string; // ISO string with +07:00
  endAtIso: string; // ISO string with +07:00
  durationMinutes: number;
  title: string;
  meetingType: string; // e.g. 'Rapat Internal', 'Rapat Eksternal / Tamu', 'Koordinasi Pimpinan'
  isSensitive: boolean;
  requesterName: string;
  requesterUnit: string;
  requesterWhatsapp?: string; // Redacted for USER role
  paymentNote?: string; // Redacted for USER role
  status: BookingStatus;
  statusReason?: string;
  createdAtIso: string;
  expiresAtIso?: string | null; // created_at + 1 jam for PENDING_HOLD
  updatedAtIso: string;
}

export interface AuditLogRecord {
  id: string;
  bookingId: string;
  timestampIso: string;
  action: AuditAction;
  oldStatus: BookingStatus | 'NONE' | 'CONFIG';
  newStatus: BookingStatus | 'CONFIG';
  actorRole: 'USER' | 'ADMIN' | 'SISTEM';
  actorName: string;
  reason: string;
  resourceLabel?: string;
  meetingSummary?: string;
}

export interface TimeSlotInfo {
  startTime: string;
  endTime: string;
  label: string;
  isBreakBlocked: boolean;
  occupiedAccounts: Array<{
    accountId: string;
    accountLabel: string;
    booking: BookingRecord;
  }>;
  availableAccountIds: string[];
  isFullyOccupied: boolean;
}

export interface DayAvailabilitySummary {
  date: string;
  resourceType: ResourceType;
  totalActiveSlots: number;
  occupiedSlotUnits: number;
  confirmedUnits: number;
  pendingHoldUnits: number;
  occupancyRatio: number; // 0..1
  occupancyPercent: number; // 0..100
  isFull: boolean; // >= 80%
  slots: TimeSlotInfo[];
}

export interface CreateBookingPayload {
  resourceType: ResourceType;
  resourceAccountId?: string;
  date: string;
  startTime: string;
  endTime: string;
  title: string;
  meetingType: string;
  isSensitive: boolean;
  requesterName: string;
  requesterUnit: string;
  requesterWhatsapp: string;
  paymentNote?: string;
}

export interface AiAlternativeOption {
  title: string;
  category: 'SAME_DAY' | 'SPLIT_SESSION' | 'MOVE_DAY' | 'SWITCH_ZOOM' | 'PAID_ZOOM' | 'ESCALATE_HUMAN';
  description: string;
  suggestedResourceType?: ResourceType;
  suggestedDate?: string;
  suggestedStartTime?: string;
  suggestedEndTime?: string;
  requiresConfirmationNote?: string;
  waDraftMessage?: string;
}

export interface AiConciergeResponse {
  status: 'SUGGESTIONS' | 'REFUSED_GUARDRAIL';
  summary: string;
  guardrailNotice?: string;
  options: AiAlternativeOption[];
  waDraft?: string;
  modelUsed: string;
}
