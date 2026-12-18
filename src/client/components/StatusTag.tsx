import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Hourglass,
  ShieldAlert,
  TimerOff,
  XCircle,
} from 'lucide-react';
import type { BookingStatus } from '../../shared/types';

interface StatusTagProps {
  status: BookingStatus;
  compact?: boolean;
}

const STATUS_META: Record<
  BookingStatus,
  {
    label: string;
    classes: string;
    Icon: typeof CheckCircle2;
  }
> = {
  PENDING: {
    label: 'Menunggu Approval (PENDING)',
    classes: 'bg-blue-50 text-blue-800 border-blue-200',
    Icon: Hourglass,
  },
  CONFIRMED: {
    label: 'Disetujui (CONFIRMED)',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Icon: CheckCircle2,
  },
  PENDING_HOLD: {
    label: 'Hold 1 Jam (PENDING_HOLD)',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: Clock,
  },
  EXPIRED: {
    label: 'Kedaluwarsa (EXPIRED)',
    classes: 'bg-slate-100 text-slate-600 border-slate-200',
    Icon: TimerOff,
  },
  REJECTED: {
    label: 'Ditolak (REJECTED)',
    classes: 'bg-red-50 text-red-800 border-red-200',
    Icon: XCircle,
  },
  CANCELLED: {
    label: 'Dibatalkan (CANCELLED)',
    classes: 'bg-slate-100 text-slate-600 border-slate-200',
    Icon: XCircle,
  },
  CANCELLED_BY_ESCALATION: {
    label: 'Eskalasi Pimpinan',
    classes: 'bg-red-50 text-red-900 border-red-300',
    Icon: ShieldAlert,
  },
};

export function StatusTag({ status, compact = false }: StatusTagProps) {
  const meta = STATUS_META[status] || {
    label: status,
    classes: 'bg-slate-100 text-slate-700 border-slate-200',
    Icon: AlertTriangle,
  };
  const Icon = meta.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 border rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${meta.classes}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{compact ? status : meta.label}</span>
    </span>
  );
}
