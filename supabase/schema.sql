-- Skema PostgreSQL / Supabase untuk Aplikasi Booking Ruang Rapat & Akun Zoom
-- Balai Teknik Perkeretaapian Kelas I Surabaya

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE resource_type AS ENUM ('RUANG_RAPAT', 'ZOOM_INTERNAL', 'ZOOM_BERBAYAR');
CREATE TYPE booking_status AS ENUM (
  'PENDING',
  'CONFIRMED',
  'PENDING_HOLD',
  'EXPIRED',
  'REJECTED',
  'CANCELLED',
  'CANCELLED_BY_ESCALATION'
);

CREATE TABLE IF NOT EXISTS app_config (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  open_hour INTEGER NOT NULL DEFAULT 8,
  close_hour INTEGER NOT NULL DEFAULT 17,
  slot_minutes INTEGER NOT NULL DEFAULT 60,
  break_start TEXT NOT NULL DEFAULT '11:30',
  break_end TEXT NOT NULL DEFAULT '12:30',
  full_threshold_percent INTEGER NOT NULL DEFAULT 80,
  zoom_internal_count INTEGER NOT NULL DEFAULT 1,
  zoom_internal_link TEXT NOT NULL DEFAULT 'https://zoom.us/j/92549775228',
  zoom_internal_meeting_id TEXT NOT NULL DEFAULT '925 4977 5228',
  zoom_internal_passcode TEXT NOT NULL DEFAULT 'BTPSBY2026',
  hold_duration_minutes INTEGER NOT NULL DEFAULT 60,
  admin_whatsapp TEXT NOT NULL DEFAULT '6281234567890',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  resource_type resource_type NOT NULL,
  resource_account_id TEXT NOT NULL,
  resource_label TEXT NOT NULL,
  booking_date DATE NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 60),
  title TEXT NOT NULL,
  meeting_type TEXT NOT NULL,
  is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  requester_name TEXT NOT NULL,
  requester_unit TEXT NOT NULL,
  requester_whatsapp TEXT NOT NULL,
  payment_note TEXT,
  status booking_status NOT NULL,
  status_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_date_resource
  ON bookings (booking_date, resource_type, status);

CREATE INDEX IF NOT EXISTS idx_bookings_expires_at
  ON bookings (expires_at)
  WHERE status = 'PENDING_HOLD';

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  action TEXT NOT NULL,
  old_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  resource_label TEXT,
  meeting_summary TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON audit_logs (created_at DESC);

-- Fungsi auto-release berbasis timestamp server (dapat dijalankan via pg_cron / Vercel Cron)
CREATE OR REPLACE FUNCTION release_expired_holds()
RETURNS INTEGER AS $$
DECLARE
  released_count INTEGER;
BEGIN
  WITH expired_rows AS (
    UPDATE bookings
    SET status = 'EXPIRED',
        status_reason = 'Batas waktu hold 1 jam terlampaui tanpa konfirmasi Admin',
        updated_at = NOW()
    WHERE status = 'PENDING_HOLD'
      AND expires_at <= NOW()
    RETURNING id, resource_label, title
  )
  INSERT INTO audit_logs (id, booking_id, action, old_status, new_status, actor_role, actor_name, reason, resource_label, meeting_summary)
  SELECT
    'AUD-' || EXTRACT(EPOCH FROM NOW())::BIGINT || '-' || substr(md5(random()::text), 1, 5),
    id,
    'AUTO_EXPIRE',
    'PENDING_HOLD',
    'EXPIRED',
    'SISTEM',
    'Auto-Release Server',
    'Hold 1 jam berakhir tanpa konfirmasi Admin',
    resource_label,
    title
  FROM expired_rows;

  GET DIAGNOSTICS released_count = ROW_COUNT;
  RETURN released_count;
END;
$$ LANGUAGE plpgsql;
