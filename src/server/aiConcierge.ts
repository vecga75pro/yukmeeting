import { addDaysWib, formatWibDateLong } from '../shared/schedule';
import type { AiConciergeResponse, ResourceType } from '../shared/types';
import type { BookingRepository } from './repository';

export interface AiConciergeRequestInput {
  date: string;
  resourceType: ResourceType;
  requestedStartTime: string;
  requestedEndTime: string;
  durationMinutes: number;
  meetingType: string;
  meetingTitle?: string;
  requesterName?: string;
  requesterUnit?: string;
  userQuestion?: string;
}

const AI_MODEL = 'gemini-4-hydrogen';

const SYSTEM_INSTRUCTION = `Anda adalah Agen AI Ringan (Guardrailed Concierge) untuk Aplikasi Booking Ruang Rapat & Akun Zoom di Balai Teknik Perkeretaapian Kelas I Surabaya.

KONTEKS SUMBER DAYA:
- Kantor memiliki 1 Ruang Rapat Fisik dan 1 Akun Zoom Kantor (dengan link, Meeting ID, dan Passcode tetap).
- Jalur Zoom Berbayar (Ad-Hoc) TIDAK muncul di menu reguler dan HANYA ditawarkan apabila jam yang diinginkan pada Akun Zoom Kantor tidak tersedia / bentrok / tanggal PENUH (atau saat Ruang Rapat penuh dan Akun Zoom Kantor juga tidak tersedia pada jam tersebut).

PERAN & BATASAN KETAT (GUARDRAIL):
1. Tingkat Otonomi Anda HANYA "Menyarankan" (Read-Only). Anda DILARANG keras:
   - Mengunci atau membuat jadwal baru secara otomatis.
   - Melewati validasi anti-bentrok server atau jeda istirahat 11:30–12:30 WIB.
   - Menyetujui atau menolak pembayaran Zoom berbayar.
   - Menghapus, mengedit, atau memanipulasi tabel Log Audit.
   - Menimpa jadwal berstatus CONFIRMED (termasuk jadwal pimpinan).
2. Jika pengguna meminta tindakan terlarang (misalnya menyetujui Zoom berbayar langsung, menghapus log audit, menimpa jadwal pimpinan/CONFIRMED, atau memesan di jam istirahat 11:30–12:30 WIB):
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

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['SUGGESTIONS', 'REFUSED_GUARDRAIL'],
    },
    summary: { type: 'string' },
    guardrailNotice: { type: 'string' },
    waDraft: { type: 'string' },
    options: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          category: {
            type: 'string',
            enum: [
              'SAME_DAY',
              'SPLIT_SESSION',
              'MOVE_DAY',
              'SWITCH_ZOOM',
              'PAID_ZOOM',
              'ESCALATE_HUMAN',
            ],
          },
          description: { type: 'string' },
          suggestedResourceType: {
            type: 'string',
            enum: ['RUANG_RAPAT', 'ZOOM_INTERNAL', 'ZOOM_BERBAYAR'],
          },
          suggestedDate: { type: 'string' },
          suggestedStartTime: { type: 'string' },
          suggestedEndTime: { type: 'string' },
          requiresConfirmationNote: { type: 'string' },
        },
        required: ['title', 'category', 'description'],
      },
    },
  },
  required: ['status', 'summary', 'options'],
};

export async function runAiConcierge(
  repo: BookingRepository,
  input: AiConciergeRequestInput,
): Promise<AiConciergeResponse> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi pada server. Silakan periksa panel Settings > Secrets.',
    );
  }

  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  // Only read sanitized non-sensitive schedule context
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
      jamDiminta: `${input.requestedStartTime}–${input.requestedEndTime} WIB`,
      durasiMenit: input.durationMinutes,
      jenisRapat: input.meetingType,
      unitPemohon: input.requesterUnit || 'Unit Kerja Internal',
      pertanyaanTambahan: input.userQuestion?.trim() || 'Berikan saran alternatif jadwal terbaik sesuai aturan operasional.',
    },
    dataKetersediaanTersanitasi: {
      hariDipilih: dayContext,
      opsiHariBerikutnya: [
        nextDayContext.selectedDay,
        twoDaysContext.selectedDay,
      ],
    },
  };

  const interaction = await ai.interactions.create({
    model: AI_MODEL,
    system_instruction: SYSTEM_INSTRUCTION,
    input: `Analisis permintaan dan data ketersediaan tersanitasi berikut, lalu berikan output JSON sesuai skema:\n\n${JSON.stringify(sanitizedPromptPayload, null, 2)}`,
    store: false,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: RESPONSE_SCHEMA,
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Model AI tidak mengembalikan teks respons.');
  }

  const parsed = JSON.parse(rawText) as Omit<AiConciergeResponse, 'modelUsed'>;
  return {
    ...parsed,
    options: Array.isArray(parsed.options) ? parsed.options : [],
    modelUsed: AI_MODEL,
  };
}
