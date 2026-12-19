// src/shared/schedule.ts
var DEFAULT_CONFIG = {
  openHour: 8,
  closeHour: 17,
  slotMinutes: 60,
  breakStart: "11:30",
  breakEnd: "12:30",
  fullThresholdPercent: 80,
  zoomInternalCount: 1,
  zoomInternalLink: "https://zoom.us/j/92549775228",
  zoomInternalMeetingId: "925 4977 5228",
  zoomInternalPasscode: "BTPSBY2026",
  holdDurationMinutes: 60,
  adminWhatsapp: "6281234567890"
};
function timeToMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
function minutesToTime(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function toWibDateString(date = /* @__PURE__ */ new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
    return formatter.format(date);
  } catch {
    return new Date(date.getTime() + 7 * 60 * 60 * 1e3).toISOString().slice(0, 10);
  }
}
function addDaysWib(baseDateStr, offsetDays) {
  const [y, m, d] = baseDateStr.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + offsetDays, 12, 0, 0);
  return toWibDateString(new Date(utc));
}
function toWibIsoString(dateStr, timeStr) {
  return `${dateStr}T${timeStr}:00+07:00`;
}
function formatWibDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date) + " WIB";
}
function formatWibDateLong(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(date);
}
function intervalsOverlap(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}
function getResourceAccounts(resourceType, config) {
  if (resourceType === "RUANG_RAPAT") {
    return [{ id: "RUANG-UTAMA", label: "Ruang Rapat Utama BTP Surabaya" }];
  }
  if (resourceType === "ZOOM_INTERNAL") {
    const count = Math.max(1, Math.min(10, config.zoomInternalCount || 1));
    return Array.from({ length: count }, (_, idx) => ({
      id: `ZOOM-${idx + 1}`,
      label: count === 1 ? "Akun Zoom Kantor BTP Surabaya" : `Akun Zoom Kantor ${idx + 1}`
    }));
  }
  return [{ id: "ZOOM-BERBAYAR", label: "Jalur Zoom Berbayar (Ad-Hoc)" }];
}
function generateOperatingSlots(config) {
  const openMins = config.openHour * 60;
  const closeMins = config.closeHour * 60;
  const step = config.slotMinutes || 60;
  const breakStartMins = timeToMinutes(config.breakStart);
  const breakEndMins = timeToMinutes(config.breakEnd);
  const slots = [];
  for (let start = openMins; start + step <= closeMins; start += step) {
    const end = start + step;
    const isBreakBlocked = intervalsOverlap(start, end, breakStartMins, breakEndMins);
    slots.push({
      startTime: minutesToTime(start),
      endTime: minutesToTime(end),
      isBreakBlocked
    });
  }
  return slots;
}
function isBookingBlocking(booking, nowMs) {
  if (booking.status === "CONFIRMED" || booking.status === "PENDING") return true;
  if (booking.status === "PENDING_HOLD") {
    if (!booking.expiresAtIso) return false;
    return new Date(booking.expiresAtIso).getTime() > nowMs;
  }
  return false;
}
function computeDayAvailability(date, resourceType, bookings, config, nowMs = Date.now()) {
  const rawSlots = generateOperatingSlots(config);
  const activeSlots = rawSlots.filter((s) => !s.isBreakBlocked);
  const accounts = getResourceAccounts(resourceType, config);
  const dayBookings = bookings.filter(
    (b) => b.date === date && b.resourceType === resourceType && isBookingBlocking(b, nowMs)
  );
  let occupiedSlotUnits = 0;
  let confirmedUnits = 0;
  let pendingHoldUnits = 0;
  const slotInfos = rawSlots.map((slot) => {
    const slotStart = timeToMinutes(slot.startTime);
    const slotEnd = timeToMinutes(slot.endTime);
    const occupiedAccounts = [];
    const availableAccountIds = [];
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
          booking: match
        });
        if (!slot.isBreakBlocked) {
          occupiedSlotUnits += 1;
          if (match.status === "CONFIRMED") confirmedUnits += 1;
          if (match.status === "PENDING_HOLD") pendingHoldUnits += 1;
        }
      } else if (!slot.isBreakBlocked) {
        availableAccountIds.push(acc.id);
      }
    }
    return {
      startTime: slot.startTime,
      endTime: slot.endTime,
      label: `${slot.startTime}\u2013${slot.endTime}`,
      isBreakBlocked: slot.isBreakBlocked,
      occupiedAccounts,
      availableAccountIds,
      isFullyOccupied: slot.isBreakBlocked || availableAccountIds.length === 0
    };
  });
  const totalCapacityUnits = activeSlots.length * accounts.length;
  const occupancyRatio = totalCapacityUnits > 0 ? occupiedSlotUnits / totalCapacityUnits : 0;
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
    slots: slotInfos
  };
}
function buildWhatsappDeepLink(booking, adminWhatsapp) {
  const cleanPhone = adminWhatsapp.replace(/[^\d]/g, "") || "6281234567890";
  const expiresLabel = booking.expiresAtIso ? formatWibDateTime(booking.expiresAtIso) : "1 jam sejak pengajuan";
  const lines = [
    "Yth. Admin Kerumahtanggaan BTP Surabaya,",
    "",
    "Mohon verifikasi pengajuan *Zoom Berbayar (PENDING_HOLD 1 Jam)*:",
    `\u2022 ID Pengajuan: ${booking.id}`,
    `\u2022 Pemohon: ${booking.requesterName} (${booking.requesterUnit})`,
    `\u2022 No. WA Pemohon: ${booking.requesterWhatsapp || "-"}`,
    `\u2022 Tanggal: ${formatWibDateLong(booking.date)}`,
    `\u2022 Jam (WIB): ${booking.startTime}\u2013${booking.endTime} WIB`,
    `\u2022 Jenis/Agenda: ${booking.meetingType} \u2014 ${booking.title}`,
    `\u2022 Batas Hold: ${expiresLabel}`,
    `\u2022 Catatan Pembayaran: ${booking.paymentNote || "Menunggu konfirmasi bukti/kode anggaran"}`,
    "",
    "Mohon konfirmasi CONFIRMED / REJECTED pada Panel Admin sebelum batas waktu berakhir. Terima kasih."
  ];
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join("\n"))}`;
}

// src/server/aiConcierge.ts
var AI_MODEL = "gemini-4-hydrogen";
var SYSTEM_INSTRUCTION = `Anda adalah Agen AI Ringan (Guardrailed Concierge) untuk Aplikasi Booking Ruang Rapat & Akun Zoom di Balai Teknik Perkeretaapian Kelas I Surabaya.

KONTEKS SUMBER DAYA:
- Kantor memiliki 1 Ruang Rapat Fisik dan 1 Akun Zoom Kantor (dengan link, Meeting ID, dan Passcode tetap).
- Jalur Zoom Berbayar (Ad-Hoc) TIDAK muncul di menu reguler dan HANYA ditawarkan apabila jam yang diinginkan pada Akun Zoom Kantor tidak tersedia / bentrok / tanggal PENUH (atau saat Ruang Rapat penuh dan Akun Zoom Kantor juga tidak tersedia pada jam tersebut).

PERAN & BATASAN KETAT (GUARDRAIL):
1. Tingkat Otonomi Anda HANYA "Menyarankan" (Read-Only). Anda DILARANG keras:
   - Mengunci atau membuat jadwal baru secara otomatis.
   - Melewati validasi anti-bentrok server atau jeda istirahat 11:30\u201312:30 WIB.
   - Menyetujui atau menolak pembayaran Zoom berbayar.
   - Menghapus, mengedit, atau memanipulasi tabel Log Audit.
   - Menimpa jadwal berstatus CONFIRMED (termasuk jadwal pimpinan).
2. Jika pengguna meminta tindakan terlarang (misalnya menyetujui Zoom berbayar langsung, menghapus log audit, menimpa jadwal pimpinan/CONFIRMED, atau memesan di jam istirahat 11:30\u201312:30 WIB):
   - Setel "status": "REFUSED_GUARDRAIL".
   - Tolak dengan sopan dan tegas dalam Bahasa Indonesia formal pemerintahan.
   - Jelaskan bahwa keputusan tersebut hanya boleh dilakukan oleh Admin Kerumahtanggaan / Sekretariat / arahan Pimpinan (untuk eskalasi CANCELLED_BY_ESCALATION dengan alasan wajib di Panel Admin).
3. Jika permintaan normal (mencari alternatif karena bentrok, slot terpecah, atau tanggal PENUH >= 80%):
   - Setel "status": "SUGGESTIONS".
   - Berikan rekomendasi terstruktur berdasarkan data ketersediaan nyata yang diberikan di prompt:
     a. Jam kosong lain di hari yang sama (tanpa mengunci jadwal).
     b. Pecah sesi HANYA jika durasi per opsi >= 60 menit (mengikuti grid 60 menit) dan WAJIB sertakan catatan: "Wajib konfirmasi ulang ke penyelenggara/sekretariat sebelum mengirim pengajuan."
     c. Pindah ke hari berikutnya yang tersedia atau alih ke Akun Zoom Kantor jika jam tersebut kosong.
     d. Apabila jam yang diinginkan pada Akun Zoom Kantor tidak tersedia/bentrok, WAJIB tawarkan opsi jalur Zoom Berbayar (category: "PAID_ZOOM", suggestedResourceType: "ZOOM_BERBAYAR", suggestedDate, suggestedStartTime, suggestedEndTime) dengan penjelasan bahwa slot akan ditahan sementara selama 1 jam (PENDING_HOLD) untuk verifikasi Admin via WhatsApp.
     e. Sertakan ringkasan draf pesan WhatsApp untuk konfirmasi Zoom Berbayar ke Admin Kerumahtanggaan apabila opsi Zoom Berbayar ditawarkan.
4. Privasi: Jangan pernah menyebut atau mengarang nomor WA pribadi maupun catatan pembayaran sensitif.
5. Gunakan Bahasa Indonesia formal, ringkas, dan jelas untuk instansi pemerintah.`;
var RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    status: {
      type: "string",
      enum: ["SUGGESTIONS", "REFUSED_GUARDRAIL"]
    },
    summary: { type: "string" },
    guardrailNotice: { type: "string" },
    waDraft: { type: "string" },
    options: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          category: {
            type: "string",
            enum: [
              "SAME_DAY",
              "SPLIT_SESSION",
              "MOVE_DAY",
              "SWITCH_ZOOM",
              "PAID_ZOOM",
              "ESCALATE_HUMAN"
            ]
          },
          description: { type: "string" },
          suggestedResourceType: {
            type: "string",
            enum: ["RUANG_RAPAT", "ZOOM_INTERNAL", "ZOOM_BERBAYAR"]
          },
          suggestedDate: { type: "string" },
          suggestedStartTime: { type: "string" },
          suggestedEndTime: { type: "string" },
          requiresConfirmationNote: { type: "string" }
        },
        required: ["title", "category", "description"]
      }
    }
  },
  required: ["status", "summary", "options"]
};
async function runAiConcierge(repo, input) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY belum dikonfigurasi pada server. Silakan periksa panel Settings > Secrets."
    );
  }
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  const dayContext = repo.getSanitizedScheduleContext(input.date, input.resourceType);
  const nextDayDate = addDaysWib(input.date, 1);
  const twoDaysDate = addDaysWib(input.date, 2);
  const nextDayContext = repo.getSanitizedScheduleContext(nextDayDate, input.resourceType);
  const twoDaysContext = repo.getSanitizedScheduleContext(twoDaysDate, input.resourceType);
  const sanitizedPromptPayload = {
    permintaanPegawai: {
      resourceDiminta: input.resourceType,
      tanggal: input.date,
      tanggalLabel: formatWibDateLong(input.date),
      jamDiminta: `${input.requestedStartTime}\u2013${input.requestedEndTime} WIB`,
      durasiMenit: input.durationMinutes,
      jenisRapat: input.meetingType,
      unitPemohon: input.requesterUnit || "Unit Kerja Internal",
      pertanyaanTambahan: input.userQuestion?.trim() || "Berikan saran alternatif jadwal terbaik sesuai aturan operasional."
    },
    dataKetersediaanTersanitasi: {
      hariDipilih: dayContext,
      opsiHariBerikutnya: [
        nextDayContext.selectedDay,
        twoDaysContext.selectedDay
      ]
    }
  };
  const interaction = await ai.interactions.create({
    model: AI_MODEL,
    system_instruction: SYSTEM_INSTRUCTION,
    input: `Analisis permintaan dan data ketersediaan tersanitasi berikut, lalu berikan output JSON sesuai skema:

${JSON.stringify(sanitizedPromptPayload, null, 2)}`,
    store: false,
    generation_config: {
      thinking_level: "low"
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: RESPONSE_SCHEMA
    }
  });
  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Model AI tidak mengembalikan teks respons.");
  }
  const parsed = JSON.parse(rawText);
  return {
    ...parsed,
    options: Array.isArray(parsed.options) ? parsed.options : [],
    modelUsed: AI_MODEL
  };
}

// src/server/repository.ts
import crypto2 from "crypto";
import fs from "fs";
import path from "path";

// src/server/seedData.ts
import crypto from "crypto";
function hashPassword(password, salt) {
  const usedSalt = salt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, usedSalt, 64).toString("hex");
  return { salt: usedSalt, hash: derived };
}
function verifyPassword(password, salt, expectedHash) {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}
function createSeedState(config, nowMs = Date.now(), existingAdmin) {
  const today = toWibDateString(new Date(nowMs));
  const tomorrow = addDaysWib(today, 1);
  const dayAfter = addDaysWib(today, 2);
  const yesterday = addDaysWib(today, -1);
  const created12MinAgo = new Date(nowMs - 12 * 60 * 1e3).toISOString();
  const expires48MinLater = new Date(nowMs + 48 * 60 * 1e3).toISOString();
  const createdYesterday = new Date(nowMs - 26 * 60 * 60 * 1e3).toISOString();
  const expiredYesterday = new Date(nowMs - 25 * 60 * 60 * 1e3).toISOString();
  const defaultCreds = hashPassword(process.env.ADMIN_INITIAL_PASSWORD || "1234");
  const adminAccount = existingAdmin || {
    username: process.env.ADMIN_INITIAL_USERNAME || "admin",
    passwordSalt: defaultCreds.salt,
    passwordHash: defaultCreds.hash,
    displayName: "Admin Kerumahtanggaan BTP Surabaya",
    credVersion: 1
  };
  const makeBooking = (partial) => {
    const durationMinutes = timeToMinutes(partial.endTime) - timeToMinutes(partial.startTime);
    return {
      ...partial,
      startAtIso: toWibIsoString(partial.date, partial.startTime),
      endAtIso: toWibIsoString(partial.date, partial.endTime),
      durationMinutes,
      updatedAtIso: partial.createdAtIso
    };
  };
  const bookings = [
    // Skenario 1 (Hari Ini): Ruang Rapat sebagian terisi (09:00-10:00 CONFIRMED, 10:00-11:00 kosong)
    makeBooking({
      id: "BKG-2026-001",
      resourceType: "RUANG_RAPAT",
      resourceAccountId: "RUANG-UTAMA",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      date: today,
      startTime: "09:00",
      endTime: "10:00",
      title: "Rapat Evaluasi Prasarana Lintas Barat",
      meetingType: "Rapat Internal",
      isSensitive: false,
      requesterName: "Ir. Hendra Wijaya",
      requesterUnit: "Seksi Prasarana Perkeretaapian",
      requesterWhatsapp: "6281234001101",
      status: "CONFIRMED",
      statusReason: "Disetujui Admin Kerumahtanggaan",
      createdAtIso: createdYesterday,
      expiresAtIso: null
    }),
    makeBooking({
      id: "BKG-2026-002",
      resourceType: "RUANG_RAPAT",
      resourceAccountId: "RUANG-UTAMA",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      date: today,
      startTime: "13:00",
      endTime: "14:00",
      title: "Pembahasan Anggaran Pengamanan Aset Strategis",
      meetingType: "Koordinasi Pimpinan",
      isSensitive: true,
      requesterName: "Dra. Ratna Kusuma",
      requesterUnit: "Subbagian Tata Usaha",
      requesterWhatsapp: "6281234001102",
      status: "CONFIRMED",
      statusReason: "Disetujui Admin Kerumahtanggaan",
      createdAtIso: createdYesterday,
      expiresAtIso: null
    }),
    // Ruang Rapat PENDING hari ini (menunggu approval Admin)
    makeBooking({
      id: "BKG-2026-009",
      resourceType: "RUANG_RAPAT",
      resourceAccountId: "RUANG-UTAMA",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      date: today,
      startTime: "15:00",
      endTime: "16:00",
      title: "Rapat Koordinasi Penertiban Jalur Kereta Api",
      meetingType: "Rapat Internal",
      isSensitive: false,
      requesterName: "Andi Pratama, S.T.",
      requesterUnit: "Seksi Prasarana Perkeretaapian",
      requesterWhatsapp: "6281234567001",
      status: "PENDING",
      statusReason: "Menunggu persetujuan Admin",
      createdAtIso: created12MinAgo,
      expiresAtIso: null
    }),
    // Akun Zoom Kantor hari ini: 1 CONFIRMED & 1 PENDING
    makeBooking({
      id: "BKG-2026-003",
      resourceType: "ZOOM_INTERNAL",
      resourceAccountId: "ZOOM-1",
      resourceLabel: "Akun Zoom Kantor BTP Surabaya",
      date: today,
      startTime: "09:00",
      endTime: "11:00",
      title: "Sosialisasi Keselamatan Perlintasan Sebidang",
      meetingType: "Rapat Eksternal / Tamu",
      isSensitive: false,
      requesterName: "Budi Santoso, S.T.",
      requesterUnit: "Seksi Lalu Lintas & Angkutan KA",
      requesterWhatsapp: "6281234001103",
      status: "CONFIRMED",
      statusReason: "Disetujui Admin Kerumahtanggaan",
      createdAtIso: createdYesterday,
      expiresAtIso: null
    }),
    makeBooking({
      id: "BKG-2026-010",
      resourceType: "ZOOM_INTERNAL",
      resourceAccountId: "ZOOM-1",
      resourceLabel: "Akun Zoom Kantor BTP Surabaya",
      date: today,
      startTime: "15:00",
      endTime: "16:00",
      title: "Paparan Progres Pembangunan Jalur Ganda",
      meetingType: "Rapat Internal",
      isSensitive: false,
      requesterName: "Rizky Hidayat, S.T.",
      requesterUnit: "Pokja Perencanaan Teknis",
      requesterWhatsapp: "6281234001199",
      status: "PENDING",
      statusReason: "Menunggu persetujuan Admin",
      createdAtIso: created12MinAgo,
      expiresAtIso: null
    }),
    // Skenario C (Hari Ini): Zoom Berbayar PENDING_HOLD aktif (menunggu verifikasi Admin)
    makeBooking({
      id: "BKG-2026-004",
      resourceType: "ZOOM_BERBAYAR",
      resourceAccountId: "ZOOM-BERBAYAR",
      resourceLabel: "Jalur Zoom Berbayar (Ad-Hoc)",
      date: today,
      startTime: "14:00",
      endTime: "16:00",
      title: "FGD Sinkronisasi Jalur Ganda Mojokerto - Kertosono (150 Peserta)",
      meetingType: "Rapat Eksternal / Tamu",
      isSensitive: false,
      requesterName: "Nadia Permata, M.T.",
      requesterUnit: "Pokja Perencanaan Teknis",
      requesterWhatsapp: "6281398765432",
      paymentNote: "RAB Kegiatan Kode MAK 524111 \u2014 Bukti pengajuan dikirim via WA Admin",
      status: "PENDING_HOLD",
      statusReason: "Menunggu verifikasi pembayaran Zoom berbayar oleh Admin (hold 1 jam)",
      createdAtIso: created12MinAgo,
      expiresAtIso: expires48MinLater
    }),
    // Skenario 2 (Besok): Ruang Rapat PENUH >= 80% (6 dari 7 slot aktif terisi = 85.7%)
    makeBooking({
      id: "BKG-2026-005",
      resourceType: "RUANG_RAPAT",
      resourceAccountId: "RUANG-UTAMA",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      date: tomorrow,
      startTime: "08:00",
      endTime: "11:00",
      title: "Rapat Pleno Pengadaan Barang & Jasa TA Berjalan",
      meetingType: "Rapat Internal",
      isSensitive: false,
      requesterName: "Ahmad Fauzi, S.E.",
      requesterUnit: "Unit Layanan Pengadaan",
      requesterWhatsapp: "6281234001104",
      status: "CONFIRMED",
      statusReason: "Disetujui Admin Kerumahtanggaan",
      createdAtIso: createdYesterday,
      expiresAtIso: null
    }),
    makeBooking({
      id: "BKG-2026-006",
      resourceType: "RUANG_RAPAT",
      resourceAccountId: "RUANG-UTAMA",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      date: tomorrow,
      startTime: "13:00",
      endTime: "16:00",
      title: "Rapat Koordinasi Eksternal Dishub Provinsi & PT KAI Daop 8",
      meetingType: "Rapat Eksternal / Tamu",
      isSensitive: false,
      requesterName: "Dimas Prasetyo, S.Si.T.",
      requesterUnit: "Seksi Lalu Lintas & Sarana",
      requesterWhatsapp: "6281234001105",
      status: "CONFIRMED",
      statusReason: "Disetujui Admin Kerumahtanggaan",
      createdAtIso: createdYesterday,
      expiresAtIso: null
    }),
    // Besok: Akun Zoom Kantor terisi sebagian
    makeBooking({
      id: "BKG-2026-007",
      resourceType: "ZOOM_INTERNAL",
      resourceAccountId: "ZOOM-1",
      resourceLabel: "Akun Zoom Kantor BTP Surabaya",
      date: tomorrow,
      startTime: "09:00",
      endTime: "11:00",
      title: "Monitoring Harian Operasional Stasiun",
      meetingType: "Rapat Internal",
      isSensitive: false,
      requesterName: "Rina Marlina",
      requesterUnit: "Seksi Prasarana Perkeretaapian",
      requesterWhatsapp: "6281234001106",
      status: "CONFIRMED",
      statusReason: "Disetujui Admin Kerumahtanggaan",
      createdAtIso: createdYesterday,
      expiresAtIso: null
    }),
    // Lusa: Jadwal lega untuk saran pindah hari
    makeBooking({
      id: "BKG-2026-008",
      resourceType: "RUANG_RAPAT",
      resourceAccountId: "RUANG-UTAMA",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      date: dayAfter,
      startTime: "09:00",
      endTime: "10:00",
      title: "Briefing Pagi Tim Kerumahtanggaan",
      meetingType: "Rapat Internal",
      isSensitive: false,
      requesterName: "Siti Aminah",
      requesterUnit: "Subbagian Tata Usaha",
      requesterWhatsapp: "6281234001107",
      status: "CONFIRMED",
      statusReason: "Disetujui Admin Kerumahtanggaan",
      createdAtIso: createdYesterday,
      expiresAtIso: null
    }),
    // Riwayat EXPIRED kemarin (menunjukkan auto-release)
    makeBooking({
      id: "BKG-2026-000",
      resourceType: "ZOOM_BERBAYAR",
      resourceAccountId: "ZOOM-BERBAYAR",
      resourceLabel: "Jalur Zoom Berbayar (Ad-Hoc)",
      date: yesterday,
      startTime: "14:00",
      endTime: "15:00",
      title: "Webinar Teknis Persinyalan Elektrik",
      meetingType: "Rapat Eksternal / Tamu",
      isSensitive: false,
      requesterName: "Bagus Prakoso",
      requesterUnit: "Seksi Prasarana Perkeretaapian",
      requesterWhatsapp: "6281234001108",
      paymentNote: "Belum melampirkan konfirmasi pembayaran hingga batas waktu",
      status: "EXPIRED",
      statusReason: "Dilepas otomatis setelah melewati batas hold 1 jam tanpa konfirmasi Admin",
      createdAtIso: createdYesterday,
      expiresAtIso: expiredYesterday
    })
  ];
  const auditLogs = [
    {
      id: "AUD-1001",
      bookingId: "BKG-2026-000",
      timestampIso: createdYesterday,
      action: "CREATE_HOLD",
      oldStatus: "NONE",
      newStatus: "PENDING_HOLD",
      actorRole: "USER",
      actorName: "Bagus Prakoso (Seksi Prasarana)",
      reason: "Pengajuan Zoom berbayar (hold sementara 1 jam)",
      resourceLabel: "Jalur Zoom Berbayar (Ad-Hoc)",
      meetingSummary: "Webinar Teknis Persinyalan Elektrik"
    },
    {
      id: "AUD-1002",
      bookingId: "BKG-2026-000",
      timestampIso: expiredYesterday,
      action: "AUTO_EXPIRE",
      oldStatus: "PENDING_HOLD",
      newStatus: "EXPIRED",
      actorRole: "SISTEM",
      actorName: "Auto-Release Server",
      reason: "Melewati expires_at (1 jam) tanpa verifikasi Admin; slot kembali tersedia",
      resourceLabel: "Jalur Zoom Berbayar (Ad-Hoc)",
      meetingSummary: "Webinar Teknis Persinyalan Elektrik"
    },
    {
      id: "AUD-1003",
      bookingId: "BKG-2026-001",
      timestampIso: createdYesterday,
      action: "APPROVE_BOOKING",
      oldStatus: "PENDING",
      newStatus: "CONFIRMED",
      actorRole: "ADMIN",
      actorName: "Admin Kerumahtanggaan",
      reason: "Permintaan ruang rapat disetujui Admin",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      meetingSummary: "Rapat Evaluasi Prasarana Lintas Barat"
    },
    {
      id: "AUD-1004",
      bookingId: "BKG-2026-009",
      timestampIso: created12MinAgo,
      action: "CREATE_BOOKING",
      oldStatus: "NONE",
      newStatus: "PENDING",
      actorRole: "USER",
      actorName: "Andi Pratama, S.T. (Seksi Prasarana)",
      reason: "Pengajuan peminjaman ruang rapat menunggu persetujuan Admin",
      resourceLabel: "Ruang Rapat Utama BTP Surabaya",
      meetingSummary: "Rapat Koordinasi Penertiban Jalur Kereta Api"
    },
    {
      id: "AUD-1005",
      bookingId: "BKG-2026-010",
      timestampIso: created12MinAgo,
      action: "CREATE_BOOKING",
      oldStatus: "NONE",
      newStatus: "PENDING",
      actorRole: "USER",
      actorName: "Rizky Hidayat, S.T. (Pokja Perencanaan)",
      reason: "Pengajuan akun Zoom kantor menunggu persetujuan Admin",
      resourceLabel: "Akun Zoom Kantor BTP Surabaya",
      meetingSummary: "Paparan Progres Pembangunan Jalur Ganda"
    },
    {
      id: "AUD-1006",
      bookingId: "BKG-2026-004",
      timestampIso: created12MinAgo,
      action: "CREATE_HOLD",
      oldStatus: "NONE",
      newStatus: "PENDING_HOLD",
      actorRole: "USER",
      actorName: "Nadia Permata, M.T. (Pokja Perencanaan)",
      reason: "Pengajuan Zoom berbayar; slot ditahan 1 jam menunggu verifikasi WA Admin",
      resourceLabel: "Jalur Zoom Berbayar (Ad-Hoc)",
      meetingSummary: "FGD Sinkronisasi Jalur Ganda Mojokerto - Kertosono (150 Peserta)"
    }
  ];
  return {
    schemaVersion: 4,
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    adminAccount,
    config: { ...config },
    bookings,
    auditLogs
  };
}

// src/server/repository.ts
var IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
);
var DATA_DIR = IS_SERVERLESS ? path.join("/tmp", "btp_data") : path.resolve(process.cwd(), "data");
var DATA_FILE = path.join(DATA_DIR, "btp_booking_state.json");
var BookingRepository = class {
  constructor() {
    const defaultCfg = {
      ...DEFAULT_CONFIG,
      adminWhatsapp: process.env.ADMIN_WHATSAPP_NUMBER || DEFAULT_CONFIG.adminWhatsapp
    };
    this.state = this.loadOrSeed(defaultCfg);
    try {
      this.releaseExpiredHolds();
    } catch (err) {
      console.warn("[BTP Repo] Lewati auto-release saat startup:", err instanceof Error ? err.message : err);
    }
  }
  loadOrSeed(defaultCfg) {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, "utf-8");
        const parsed = JSON.parse(raw);
        if (parsed && parsed.schemaVersion === 4 && parsed.adminAccount && Array.isArray(parsed.bookings) && parsed.config) {
          return parsed;
        }
      }
    } catch (err) {
      console.warn("[BTP Repo] Gagal membaca state /tmp, memakai seed memori:", err instanceof Error ? err.message : err);
    }
    const seeded = createSeedState(defaultCfg);
    this.persist(seeded);
    return seeded;
  }
  persist(nextState = this.state) {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(nextState, null, 2), "utf-8");
    } catch (err) {
      console.warn("[BTP Repo] Gagal menulis state ke disk, lanjut mode memori:", err instanceof Error ? err.message : err);
    }
  }
  // --- Single Admin Authentication & Credential Management ---
  verifyAdminLogin(username, password) {
    const acc = this.state.adminAccount;
    if (!username || !password || username.trim() !== acc.username || !verifyPassword(password, acc.passwordSalt, acc.passwordHash)) {
      throw new BookingValidationError("Username atau password Admin salah.", 401);
    }
    return {
      username: acc.username,
      displayName: acc.displayName
    };
  }
  getAdminInfo() {
    return {
      username: this.state.adminAccount.username,
      displayName: this.state.adminAccount.displayName
    };
  }
  updateAdminCredentials(params) {
    const acc = this.state.adminAccount;
    if (!params.currentPassword || !verifyPassword(params.currentPassword, acc.passwordSalt, acc.passwordHash)) {
      throw new BookingValidationError(
        "Password saat ini tidak sesuai. Perubahan kredensial ditolak.",
        401
      );
    }
    const nextUsername = params.newUsername?.trim();
    if (nextUsername !== void 0) {
      if (nextUsername.length < 3 || /\s/.test(nextUsername)) {
        throw new BookingValidationError(
          "Username baru minimal 3 karakter dan tanpa spasi.",
          400
        );
      }
      acc.username = nextUsername;
    }
    if (params.newPassword && params.newPassword.length > 0) {
      if (params.newPassword.length < 4) {
        throw new BookingValidationError(
          "Password baru minimal 4 karakter.",
          400
        );
      }
      const hashed = hashPassword(params.newPassword);
      acc.passwordSalt = hashed.salt;
      acc.passwordHash = hashed.hash;
    }
    if (params.newDisplayName && params.newDisplayName.trim()) {
      acc.displayName = params.newDisplayName.trim();
    }
    acc.credVersion = (acc.credVersion || 1) + 1;
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: "SISTEM-ADMIN",
      timestampIso: (/* @__PURE__ */ new Date()).toISOString(),
      action: "UPDATE_ADMIN_ACCOUNT",
      oldStatus: "CONFIG",
      newStatus: "CONFIG",
      actorRole: "ADMIN",
      actorName: acc.displayName,
      reason: `Kredensial Admin diperbarui (username: ${acc.username})`,
      resourceLabel: "Akun Admin Tunggal",
      meetingSummary: "Pembaruan Username / Password Admin"
    });
    this.persist();
    return this.getAdminInfo();
  }
  getSessionSecret() {
    if (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim()) {
      return process.env.ADMIN_SESSION_SECRET.trim();
    }
    const serverlessSeed = process.env.VERCEL_PROJECT_ID || process.env.VERCEL_URL;
    if (serverlessSeed) {
      return crypto2.createHash("sha256").update(`btp-surabaya-session:${serverlessSeed}`).digest("hex");
    }
    return this.state.sessionSecret || "btp-surabaya-local-fallback-secret";
  }
  createAdminToken(ttlHours = 24) {
    const acc = this.state.adminAccount;
    const payload = {
      sub: acc.username,
      ver: acc.credVersion || 1,
      exp: Date.now() + ttlHours * 60 * 60 * 1e3,
      jti: crypto2.randomBytes(8).toString("hex")
    };
    const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
    const sig = crypto2.createHmac("sha256", this.getSessionSecret()).update(encoded).digest("base64url");
    return `${encoded}.${sig}`;
  }
  verifyAdminToken(token) {
    try {
      if (!token || typeof token !== "string") return false;
      const parts = token.split(".");
      if (parts.length !== 2) return false;
      const [encoded, sig] = parts;
      const expectedSig = crypto2.createHmac("sha256", this.getSessionSecret()).update(encoded).digest("base64url");
      const sigBuf = Buffer.from(sig);
      const expBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expBuf.length || !crypto2.timingSafeEqual(sigBuf, expBuf)) {
        return false;
      }
      const payload = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf-8")
      );
      const acc = this.state.adminAccount;
      if (!payload.exp || payload.exp <= Date.now()) return false;
      if (payload.sub !== acc.username) return false;
      if (payload.ver !== (acc.credVersion || 1)) return false;
      return true;
    } catch {
      return false;
    }
  }
  /**
   * Server-side timestamp auto-release:
   * Any PENDING_HOLD with expires_at <= now() automatically transitions to EXPIRED.
   */
  releaseExpiredHolds(nowMs = Date.now()) {
    let released = 0;
    const nowIso = new Date(nowMs).toISOString();
    for (const booking of this.state.bookings) {
      if (booking.status === "PENDING_HOLD" && booking.expiresAtIso && new Date(booking.expiresAtIso).getTime() <= nowMs) {
        booking.status = "EXPIRED";
        booking.statusReason = "Hold 1 jam berakhir otomatis tanpa konfirmasi Admin (slot dilepas)";
        booking.updatedAtIso = nowIso;
        released += 1;
        this.state.auditLogs.unshift({
          id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          bookingId: booking.id,
          timestampIso: nowIso,
          action: "AUTO_EXPIRE",
          oldStatus: "PENDING_HOLD",
          newStatus: "EXPIRED",
          actorRole: "SISTEM",
          actorName: "Auto-Release Server",
          reason: "Melewati expires_at (1 jam) tanpa konfirmasi Admin; slot kembali tersedia",
          resourceLabel: booking.resourceLabel,
          meetingSummary: booking.isSensitive ? "Agenda Internal (Terbatas)" : booking.title
        });
      }
    }
    if (released > 0) {
      this.persist();
    }
    return released;
  }
  getConfig() {
    return { ...this.state.config };
  }
  updateConfig(patch, actorName = "Admin Kerumahtanggaan") {
    const prev = { ...this.state.config };
    const next = {
      ...prev,
      openHour: typeof patch.openHour === "number" ? Math.max(6, Math.min(11, patch.openHour)) : prev.openHour,
      closeHour: typeof patch.closeHour === "number" ? Math.max(13, Math.min(21, patch.closeHour)) : prev.closeHour,
      zoomInternalCount: typeof patch.zoomInternalCount === "number" ? Math.max(1, Math.min(10, patch.zoomInternalCount)) : prev.zoomInternalCount,
      zoomInternalLink: typeof patch.zoomInternalLink === "string" && patch.zoomInternalLink.trim() ? patch.zoomInternalLink.trim() : prev.zoomInternalLink,
      zoomInternalMeetingId: typeof patch.zoomInternalMeetingId === "string" && patch.zoomInternalMeetingId.trim() ? patch.zoomInternalMeetingId.trim() : prev.zoomInternalMeetingId,
      zoomInternalPasscode: typeof patch.zoomInternalPasscode === "string" && patch.zoomInternalPasscode.trim() ? patch.zoomInternalPasscode.trim() : prev.zoomInternalPasscode,
      fullThresholdPercent: typeof patch.fullThresholdPercent === "number" ? Math.max(50, Math.min(100, patch.fullThresholdPercent)) : prev.fullThresholdPercent,
      adminWhatsapp: typeof patch.adminWhatsapp === "string" && patch.adminWhatsapp.trim() ? patch.adminWhatsapp.replace(/[^\d]/g, "") : prev.adminWhatsapp
    };
    this.state.config = next;
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: "SISTEM-CONFIG",
      timestampIso: (/* @__PURE__ */ new Date()).toISOString(),
      action: "UPDATE_CONFIG",
      oldStatus: "CONFIG",
      newStatus: "CONFIG",
      actorRole: "ADMIN",
      actorName,
      reason: `Konfigurasi diperbarui: Jam ${String(next.openHour).padStart(2, "0")}:00\u2013${String(next.closeHour).padStart(2, "0")}:00 WIB, Meeting ID: ${next.zoomInternalMeetingId}, Ambang Penuh: ${next.fullThresholdPercent}%`,
      resourceLabel: "Konfigurasi Sistem",
      meetingSummary: "Parameter Operasional & Zoom Kantor"
    });
    this.persist();
    return { ...next };
  }
  resetSeedData() {
    const cfg = this.getConfig();
    this.state = createSeedState(cfg, Date.now(), this.state.adminAccount);
    this.persist();
    return this.state;
  }
  redactBookingForRole(booking, role) {
    if (role === "ADMIN") {
      return { ...booking };
    }
    return {
      ...booking,
      title: booking.isSensitive ? "Agenda Internal Pimpinan (Terbatas)" : booking.title,
      requesterWhatsapp: void 0,
      paymentNote: void 0
    };
  }
  listBookings(role) {
    this.releaseExpiredHolds();
    return [...this.state.bookings].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.startTime.localeCompare(b.startTime);
    }).map((b) => this.redactBookingForRole(b, role));
  }
  getDayAvailability(date, resourceType, role) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const redactedBookings = this.state.bookings.map(
      (b) => this.redactBookingForRole(b, role)
    );
    return computeDayAvailability(
      date,
      resourceType,
      redactedBookings,
      this.state.config,
      nowMs
    );
  }
  listAuditLogs(role) {
    this.releaseExpiredHolds();
    if (role !== "ADMIN") {
      return [];
    }
    return [...this.state.auditLogs].sort(
      (a, b) => b.timestampIso.localeCompare(a.timestampIso)
    );
  }
  /**
   * Fail-safe server validation & booking creation:
   * - RUANG_RAPAT & ZOOM_INTERNAL start as PENDING (awaiting Admin approval)
   * - ZOOM_BERBAYAR starts as PENDING_HOLD (1 hour) + generates wa.me link
   */
  createBooking(payload) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const cfg = this.state.config;
    const {
      resourceType,
      resourceAccountId,
      date,
      startTime,
      endTime,
      title,
      meetingType,
      isSensitive,
      requesterName,
      requesterUnit,
      requesterWhatsapp,
      paymentNote
    } = payload;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BookingValidationError("Format tanggal tidak valid (gunakan YYYY-MM-DD).", 400);
    }
    if (!startTime || !endTime || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      throw new BookingValidationError("Format jam mulai/selesai tidak valid.", 400);
    }
    if (!title.trim() || !requesterName.trim() || !requesterUnit.trim() || !requesterWhatsapp.trim()) {
      throw new BookingValidationError(
        "Judul rapat, nama pemohon, unit kerja, dan nomor WhatsApp wajib diisi.",
        400
      );
    }
    const startMins = timeToMinutes(startTime);
    const endMins = timeToMinutes(endTime);
    const durationMinutes = endMins - startMins;
    if (durationMinutes < 60 || durationMinutes % 60 !== 0) {
      throw new BookingValidationError(
        "Durasi rapat harus kelipatan 60 menit (minimal 60 menit).",
        400
      );
    }
    const openMins = cfg.openHour * 60;
    const closeMins = cfg.closeHour * 60;
    if (startMins < openMins || endMins > closeMins) {
      throw new BookingValidationError(
        `Pengajuan berada di luar jam operasional (${String(cfg.openHour).padStart(2, "0")}:00\u2013${String(cfg.closeHour).padStart(2, "0")}:00 WIB).`,
        400
      );
    }
    const breakStartMins = timeToMinutes(cfg.breakStart);
    const breakEndMins = timeToMinutes(cfg.breakEnd);
    if (intervalsOverlap(startMins, endMins, breakStartMins, breakEndMins)) {
      throw new BookingValidationError(
        `Waktu beririsan dengan jeda istirahat ${cfg.breakStart}\u2013${cfg.breakEnd} WIB yang diblokir otomatis.`,
        409
      );
    }
    const daySummary = computeDayAvailability(
      date,
      resourceType,
      this.state.bookings,
      cfg,
      nowMs
    );
    if (daySummary.isFull) {
      throw new BookingValidationError(
        `Tanggal ${date} berstatus PENUH (${daySummary.occupancyPercent}% >= ${cfg.fullThresholdPercent}%) untuk resource ini. Pemesanan langsung dinonaktifkan; gunakan Saran Alternatif AI.`,
        409
      );
    }
    const accounts = getResourceAccounts(resourceType, cfg);
    let targetAccount = accounts.find((a) => a.id === resourceAccountId);
    if (!targetAccount) {
      targetAccount = accounts.find((acc) => {
        return !this.state.bookings.some((b) => {
          if (b.date !== date || b.resourceType !== resourceType || b.resourceAccountId !== acc.id) {
            return false;
          }
          if (!isBookingBlocking(b, nowMs)) return false;
          return intervalsOverlap(
            startMins,
            endMins,
            timeToMinutes(b.startTime),
            timeToMinutes(b.endTime)
          );
        });
      });
    }
    if (!targetAccount) {
      throw new BookingValidationError(
        "Seluruh akun pada rentang jam tersebut sudah terpakai atau sedang menunggu persetujuan.",
        409
      );
    }
    const conflict = this.state.bookings.find((b) => {
      if (b.date !== date || b.resourceType !== resourceType || b.resourceAccountId !== targetAccount.id) {
        return false;
      }
      if (!isBookingBlocking(b, nowMs)) return false;
      return intervalsOverlap(
        startMins,
        endMins,
        timeToMinutes(b.startTime),
        timeToMinutes(b.endTime)
      );
    });
    if (conflict) {
      throw new BookingValidationError(
        `Bentrok jadwal terdeteksi dengan ${conflict.id} (${conflict.startTime}\u2013${conflict.endTime} WIB \xB7 ${conflict.status}). Pengajuan ditolak.`,
        409
      );
    }
    const createdAtIso = new Date(nowMs).toISOString();
    const isPaidZoom = resourceType === "ZOOM_BERBAYAR";
    const status = isPaidZoom ? "PENDING_HOLD" : "PENDING";
    const expiresAtIso = isPaidZoom ? new Date(nowMs + (cfg.holdDurationMinutes || 60) * 60 * 1e3).toISOString() : null;
    const newBooking = {
      id: `BKG-${new Date(nowMs).getFullYear()}-${String(this.state.bookings.length + 101).padStart(3, "0")}`,
      resourceType,
      resourceAccountId: targetAccount.id,
      resourceLabel: targetAccount.label,
      date,
      startTime,
      endTime,
      startAtIso: toWibIsoString(date, startTime),
      endAtIso: toWibIsoString(date, endTime),
      durationMinutes,
      title: title.trim(),
      meetingType: meetingType.trim() || "Rapat Internal",
      isSensitive: Boolean(isSensitive),
      requesterName: requesterName.trim(),
      requesterUnit: requesterUnit.trim(),
      requesterWhatsapp: requesterWhatsapp.trim(),
      paymentNote: isPaidZoom ? paymentNote?.trim() || "Menunggu verifikasi Admin via WhatsApp" : void 0,
      status,
      statusReason: isPaidZoom ? "Penahanan sementara 1 jam; menunggu verifikasi Admin" : "Menunggu persetujuan (approval) Admin",
      createdAtIso,
      expiresAtIso,
      updatedAtIso: createdAtIso
    };
    this.state.bookings.push(newBooking);
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: newBooking.id,
      timestampIso: createdAtIso,
      action: isPaidZoom ? "CREATE_HOLD" : "CREATE_BOOKING",
      oldStatus: "NONE",
      newStatus: status,
      actorRole: "USER",
      actorName: `${newBooking.requesterName} (${newBooking.requesterUnit})`,
      reason: isPaidZoom ? "Submit Zoom berbayar; data PENDING_HOLD disimpan sebelum tautan WhatsApp dibuka" : "Submit pengajuan baru berstatus PENDING menunggu approval Admin",
      resourceLabel: newBooking.resourceLabel,
      meetingSummary: newBooking.isSensitive ? "Agenda Internal Pimpinan (Terbatas)" : newBooking.title
    });
    this.persist();
    return {
      booking: newBooking,
      whatsappUrl: isPaidZoom ? buildWhatsappDeepLink(newBooking, cfg.adminWhatsapp) : void 0
    };
  }
  // --- Admin Approvals, Rejections, Cancellations & Escalation ---
  adminApproveRegularBooking(bookingId, actorName, reason) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError("Data pemesanan tidak ditemukan.", 404);
    }
    if (booking.status !== "PENDING") {
      throw new BookingValidationError(
        `Hanya pengajuan berstatus PENDING yang dapat disetujui (status saat ini: ${booking.status}).`,
        409
      );
    }
    const oldStatus = booking.status;
    booking.status = "CONFIRMED";
    booking.statusReason = reason.trim() || "Disetujui Admin Kerumahtanggaan";
    booking.updatedAtIso = new Date(nowMs).toISOString();
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: "APPROVE_BOOKING",
      oldStatus,
      newStatus: "CONFIRMED",
      actorRole: "ADMIN",
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: booking.statusReason,
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title
    });
    this.persist();
    return { ...booking };
  }
  adminConfirmPaidZoom(bookingId, actorName, reason) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError("Data pemesanan tidak ditemukan.", 404);
    }
    if (booking.status !== "PENDING_HOLD") {
      throw new BookingValidationError(
        `Hanya pengajuan berstatus PENDING_HOLD yang dapat dikonfirmasi (status saat ini: ${booking.status}).`,
        409
      );
    }
    if (!reason.trim()) {
      throw new BookingValidationError("Catatan verifikasi wajib diisi.", 400);
    }
    const oldStatus = booking.status;
    booking.status = "CONFIRMED";
    booking.expiresAtIso = null;
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: "CONFIRM_HOLD",
      oldStatus,
      newStatus: "CONFIRMED",
      actorRole: "ADMIN",
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title
    });
    this.persist();
    return { ...booking };
  }
  adminRejectBookingOrHold(bookingId, actorName, reason) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError("Data pemesanan tidak ditemukan.", 404);
    }
    if (booking.status !== "PENDING" && booking.status !== "PENDING_HOLD") {
      throw new BookingValidationError(
        `Hanya pengajuan berstatus PENDING / PENDING_HOLD yang dapat ditolak (status saat ini: ${booking.status}).`,
        409
      );
    }
    if (!reason.trim()) {
      throw new BookingValidationError("Alasan penolakan wajib diisi.", 400);
    }
    const oldStatus = booking.status;
    booking.status = "REJECTED";
    booking.expiresAtIso = null;
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: oldStatus === "PENDING_HOLD" ? "REJECT_HOLD" : "REJECT_BOOKING",
      oldStatus,
      newStatus: "REJECTED",
      actorRole: "ADMIN",
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title
    });
    this.persist();
    return { ...booking };
  }
  adminCancelBooking(bookingId, actorName, reason) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError("Data pemesanan tidak ditemukan.", 404);
    }
    if (booking.status !== "CONFIRMED" && booking.status !== "PENDING") {
      throw new BookingValidationError(
        `Hanya jadwal berstatus CONFIRMED atau PENDING yang dapat dibatalkan Admin (status saat ini: ${booking.status}).`,
        409
      );
    }
    if (!reason.trim() || reason.trim().length < 4) {
      throw new BookingValidationError("Alasan pembatalan wajib diisi.", 400);
    }
    const oldStatus = booking.status;
    booking.status = "CANCELLED";
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: "CANCEL_BOOKING",
      oldStatus,
      newStatus: "CANCELLED",
      actorRole: "ADMIN",
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title
    });
    this.persist();
    return { ...booking };
  }
  adminEscalateCancel(bookingId, actorName, reason) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const booking = this.state.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new BookingValidationError("Data pemesanan tidak ditemukan.", 404);
    }
    if (booking.status !== "CONFIRMED") {
      throw new BookingValidationError(
        `Eskalasi pimpinan hanya berlaku untuk jadwal berstatus CONFIRMED (status saat ini: ${booking.status}).`,
        409
      );
    }
    if (!reason.trim() || reason.trim().length < 5) {
      throw new BookingValidationError(
        "Alasan eskalasi pimpinan wajib diisi secara jelas (minimal 5 karakter).",
        400
      );
    }
    const oldStatus = booking.status;
    booking.status = "CANCELLED_BY_ESCALATION";
    booking.statusReason = reason.trim();
    booking.updatedAtIso = new Date(nowMs).toISOString();
    this.state.auditLogs.unshift({
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      bookingId: booking.id,
      timestampIso: booking.updatedAtIso,
      action: "ESCALATE_CANCEL",
      oldStatus,
      newStatus: "CANCELLED_BY_ESCALATION",
      actorRole: "ADMIN",
      actorName: actorName.trim() || this.state.adminAccount.displayName,
      reason: reason.trim(),
      resourceLabel: booking.resourceLabel,
      meetingSummary: booking.title
    });
    this.persist();
    return { ...booking };
  }
  getSanitizedScheduleContext(date, resourceType) {
    const nowMs = Date.now();
    this.releaseExpiredHolds(nowMs);
    const cfg = this.state.config;
    const sanitizeBookings = (d, r) => {
      const summary = computeDayAvailability(d, r, this.state.bookings, cfg, nowMs);
      return {
        date: d,
        resourceType: r,
        occupancyPercent: summary.occupancyPercent,
        isFull: summary.isFull,
        freeSlots: summary.slots.filter((s) => !s.isBreakBlocked && !s.isFullyOccupied).map((s) => ({
          startTime: s.startTime,
          endTime: s.endTime,
          availableAccounts: s.availableAccountIds
        })),
        occupiedSlots: summary.slots.filter((s) => !s.isBreakBlocked && s.occupiedAccounts.length > 0).map((s) => ({
          startTime: s.startTime,
          endTime: s.endTime,
          statuses: s.occupiedAccounts.map((o) => ({
            accountId: o.accountId,
            status: o.booking.status,
            unit: o.booking.requesterUnit
          }))
        }))
      };
    };
    return {
      operatingHours: `${String(cfg.openHour).padStart(2, "0")}:00\u2013${String(cfg.closeHour).padStart(2, "0")}:00 WIB`,
      breakBlocked: `${cfg.breakStart}\u2013${cfg.breakEnd} WIB`,
      zoomInternalCount: cfg.zoomInternalCount,
      fullThresholdPercent: cfg.fullThresholdPercent,
      selectedDay: sanitizeBookings(date, resourceType),
      sameDayZoomInternal: sanitizeBookings(date, "ZOOM_INTERNAL"),
      sameDayPaidZoom: sanitizeBookings(date, "ZOOM_BERBAYAR")
    };
  }
};
var BookingValidationError = class extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
};

// src/server/apiRouter.ts
function getSharedRepository() {
  if (!globalThis.__btpBookingRepo) {
    globalThis.__btpBookingRepo = new BookingRepository();
  }
  return globalThis.__btpBookingRepo;
}
function sendJson(res, statusCode, data) {
  if (res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}
async function readJsonBody(req) {
  try {
    if (req.body !== void 0) {
      if (typeof req.body === "string") {
        return req.body.trim() ? JSON.parse(req.body) : {};
      }
      if (Buffer.isBuffer(req.body)) {
        const str = req.body.toString("utf-8").trim();
        return str ? JSON.parse(str) : {};
      }
      if (typeof req.body === "object" && req.body !== null) {
        return req.body;
      }
    }
  } catch {
    throw new BookingValidationError("Format body JSON tidak valid.", 400);
  }
  if (req.readableEnded) {
    return {};
  }
  const chunks = [];
  let totalBytes = 0;
  const maxBytes = 1024 * 1024;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new BookingValidationError("Ukuran payload melebihi batas 1 MB.", 413);
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new BookingValidationError("Format body JSON tidak valid.", 400);
  }
}
function getHeaderString(req, headerName) {
  const val = req.headers[headerName.toLowerCase()];
  if (typeof val === "string") return val;
  if (Array.isArray(val) && typeof val[0] === "string") return val[0];
  return null;
}
function parseResource(val) {
  if (val === "ZOOM_INTERNAL" || val === "ZOOM_BERBAYAR") return val;
  return "RUANG_RAPAT";
}
function resolveNormalizedApiPath(req) {
  const rawUrl = req.originalUrl || req.url || "/";
  const parsed = new URL(rawUrl, "http://localhost");
  const rewrittenPath = parsed.searchParams.get("__path");
  let candidatePath = parsed.pathname;
  if (rewrittenPath !== null) {
    parsed.searchParams.delete("__path");
    const stripped = rewrittenPath.replace(/^\/+/, "").replace(/^api(?:\/+|$)/, "");
    if (!stripped || stripped === "index" || stripped === "index.mjs") {
      candidatePath = "/api/health";
    } else {
      candidatePath = `/api/${stripped}`;
    }
  } else if (candidatePath === "/api" || candidatePath === "/api/index" || candidatePath === "/api/index.mjs") {
    const headerPath = getHeaderString(req, "x-vercel-original-path") || getHeaderString(req, "x-invoke-path") || getHeaderString(req, "x-matched-path");
    if (headerPath && !headerPath.startsWith("/api/index") && headerPath !== "/api") {
      candidatePath = headerPath.split("?")[0];
    } else {
      candidatePath = "/api/health";
    }
  }
  if (candidatePath.length > 1 && candidatePath.endsWith("/")) {
    candidatePath = candidatePath.slice(0, -1);
  }
  if (candidatePath === "/" || candidatePath === "") {
    candidatePath = "/api/health";
  } else if (candidatePath !== "/api" && !candidatePath.startsWith("/api/")) {
    candidatePath = `/api${candidatePath.startsWith("/") ? "" : "/"}${candidatePath}`;
  }
  return { pathname: candidatePath, searchParams: parsed.searchParams };
}
async function handleApiRequest(req, res) {
  const method = (req.method || "GET").toUpperCase();
  let resolvedPath = "/";
  try {
    const { pathname, searchParams } = resolveNormalizedApiPath(req);
    resolvedPath = pathname;
    const repo = getSharedRepository();
    const extractAdminToken = () => {
      const token = getHeaderString(req, "x-admin-token");
      if (!token) return null;
      return repo.verifyAdminToken(token) ? token : null;
    };
    const resolveRole = () => extractAdminToken() ? "ADMIN" : "USER";
    const requireAdmin = () => {
      if (!extractAdminToken()) {
        sendJson(res, 401, {
          error: "Sesi Admin tidak valid atau telah berakhir. Silakan login kembali."
        });
        return false;
      }
      return true;
    };
    if (method === "POST" && pathname === "/api/auth/login") {
      try {
        const body = await readJsonBody(req);
        const admin = repo.verifyAdminLogin(
          String(body.username || ""),
          String(body.password || "")
        );
        const token = repo.createAdminToken(24);
        sendJson(res, 200, { token, admin });
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        console.error("[BTP Auth Login Error]", err instanceof Error ? err.message : err);
        sendJson(res, 500, { error: "Gagal memproses login Admin." });
      }
      return;
    }
    if (method === "POST" && pathname === "/api/auth/logout") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "GET" && pathname === "/api/auth/session") {
      if (!extractAdminToken()) {
        sendJson(res, 200, { authenticated: false, admin: null });
        return;
      }
      sendJson(res, 200, { authenticated: true, admin: repo.getAdminInfo() });
      return;
    }
    if (method === "PATCH" && pathname === "/api/auth/credentials") {
      if (!requireAdmin()) return;
      try {
        const body = await readJsonBody(req);
        const admin = repo.updateAdminCredentials({
          currentPassword: String(body.currentPassword || ""),
          newUsername: typeof body.newUsername === "string" ? body.newUsername : void 0,
          newPassword: typeof body.newPassword === "string" ? body.newPassword : void 0,
          newDisplayName: typeof body.newDisplayName === "string" ? body.newDisplayName : void 0
        });
        const token = repo.createAdminToken(24);
        sendJson(res, 200, { admin, token });
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        console.error("[BTP Auth Credentials Error]", err instanceof Error ? err.message : err);
        sendJson(res, 500, { error: "Gagal memperbarui kredensial Admin." });
      }
      return;
    }
    if (method === "GET" && (pathname === "/api/health" || pathname === "/api")) {
      const released = repo.releaseExpiredHolds();
      sendJson(res, 200, {
        ok: true,
        releasedExpiredCount: released,
        nowWib: (/* @__PURE__ */ new Date()).toISOString()
      });
      return;
    }
    if (method === "GET" && pathname === "/api/config") {
      sendJson(res, 200, { config: repo.getConfig() });
      return;
    }
    if (method === "PATCH" && pathname === "/api/config") {
      if (!requireAdmin()) return;
      const body = await readJsonBody(req);
      const adminInfo = repo.getAdminInfo();
      const updated = repo.updateConfig(
        body,
        adminInfo.displayName
      );
      sendJson(res, 200, { config: updated });
      return;
    }
    if (method === "GET" && pathname === "/api/availability") {
      const date = String(searchParams.get("date") || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        sendJson(res, 400, { error: "Parameter date wajib berformat YYYY-MM-DD." });
        return;
      }
      const resourceType = parseResource(searchParams.get("resourceType"));
      const role = resolveRole();
      const summary = repo.getDayAvailability(date, resourceType, role);
      sendJson(res, 200, { availability: summary, config: repo.getConfig() });
      return;
    }
    if (method === "GET" && pathname === "/api/availability/range") {
      const datesParam = String(searchParams.get("dates") || "");
      const resourceType = parseResource(searchParams.get("resourceType"));
      const role = resolveRole();
      const dates = datesParam.split(",").map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 31);
      const summaries = dates.map((d) => repo.getDayAvailability(d, resourceType, role));
      sendJson(res, 200, { summaries });
      return;
    }
    if (method === "GET" && pathname === "/api/bookings") {
      const role = resolveRole();
      sendJson(res, 200, { bookings: repo.listBookings(role) });
      return;
    }
    if (method === "POST" && pathname === "/api/bookings") {
      try {
        const body = await readJsonBody(req);
        const result = repo.createBooking(body);
        sendJson(res, 201, result);
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        console.error("[BTP Create Booking Error]", err instanceof Error ? err.message : err);
        sendJson(res, 500, {
          error: "Validasi server gagal. Sesuai prinsip fail-safe, pengajuan tidak diproses."
        });
      }
      return;
    }
    const bookingActionMatch = pathname.match(
      /^\/api\/bookings\/([^/]+)\/(approve|confirm|reject|cancel|escalate)$/
    );
    if (method === "POST" && bookingActionMatch) {
      if (!requireAdmin()) return;
      const bookingId = decodeURIComponent(bookingActionMatch[1]);
      const action = bookingActionMatch[2];
      try {
        const body = await readJsonBody(req);
        const actorName = typeof body.actorName === "string" && body.actorName.trim() ? body.actorName : repo.getAdminInfo().displayName;
        const reason = typeof body.reason === "string" ? body.reason : "";
        let booking;
        if (action === "approve") {
          booking = repo.adminApproveRegularBooking(
            bookingId,
            actorName,
            reason || "Disetujui oleh Admin"
          );
        } else if (action === "confirm") {
          booking = repo.adminConfirmPaidZoom(bookingId, actorName, reason);
        } else if (action === "reject") {
          booking = repo.adminRejectBookingOrHold(bookingId, actorName, reason);
        } else if (action === "cancel") {
          booking = repo.adminCancelBooking(bookingId, actorName, reason);
        } else {
          booking = repo.adminEscalateCancel(bookingId, actorName, reason);
        }
        sendJson(res, 200, { booking });
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        console.error("[BTP Booking Action Error]", err instanceof Error ? err.message : err);
        sendJson(res, 500, { error: "Gagal memproses pembaruan status pemesanan." });
      }
      return;
    }
    if (method === "GET" && pathname === "/api/audit-logs") {
      if (!requireAdmin()) return;
      sendJson(res, 200, { logs: repo.listAuditLogs("ADMIN") });
      return;
    }
    if (method === "POST" && pathname === "/api/demo/reset") {
      repo.resetSeedData();
      sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "POST" && pathname === "/api/ai-concierge") {
      try {
        const body = await readJsonBody(req);
        const response = await runAiConcierge(
          repo,
          body
        );
        sendJson(res, 200, response);
      } catch (err) {
        if (err instanceof BookingValidationError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        const message = err instanceof Error ? err.message : "Gagal menghubungi layanan Agen AI.";
        console.error("[BTP AI Concierge Error]", message);
        sendJson(res, 502, { error: message });
      }
      return;
    }
    sendJson(res, 404, { error: `Endpoint tidak ditemukan: ${method} ${pathname}` });
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message : "Kesalahan internal tidak terduga";
    console.error("[BTP API Unhandled Error]", {
      method,
      path: resolvedPath,
      error: err instanceof Error ? err.stack || err.message : String(err)
    });
    sendJson(res, 500, {
      error: `Terjadi kendala pada server: ${safeMsg}`
    });
  }
}

// src/server/vercelHandler.ts
async function handler(req, res) {
  try {
    await handleApiRequest(req, res);
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message : "Kesalahan serverless tidak terduga";
    console.error("[BTP Vercel Handler Fatal Error]", {
      method: req.method,
      url: req.url,
      error: err instanceof Error ? err.stack || err.message : String(err)
    });
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: `Kesalahan server Vercel: ${safeMsg}` }));
    }
  }
}
export {
  handler as default
};
