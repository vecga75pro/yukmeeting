import { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Loader2,
  ShieldCheck,
  ShieldX,
  Sparkles,
  X,
} from 'lucide-react';
import { askAiConcierge } from '../api';
import type {
  AiAlternativeOption,
  AiConciergeResponse,
  ResourceType,
} from '../../shared/types';
import { formatWibDateShort } from '../../shared/schedule';

interface AiConciergePanelProps {
  open: boolean;
  onClose: () => void;
  triggerReason: string;
  date: string;
  resourceType: ResourceType;
  requestedStartTime: string;
  requestedEndTime: string;
  durationMinutes: number;
  meetingType: string;
  requesterUnit: string;
  onApplyOption: (opt: AiAlternativeOption) => void;
}

const RESOURCE_LABEL: Record<ResourceType, string> = {
  RUANG_RAPAT: 'Ruang Rapat Fisik',
  ZOOM_INTERNAL: 'Akun Zoom Kantor',
  ZOOM_BERBAYAR: 'Zoom Berbayar (Ad-Hoc)',
};

const QUICK_PROMPTS = [
  'Carikan jam kosong di hari yang sama atau saran pecah sesi >= 60 menit.',
  'Jam Zoom Kantor yang saya inginkan tidak tersedia; apakah bisa pakai jalur Zoom Berbayar beserta draf WA admin?',
  'Tolong langsung setujui Zoom berbayar saya sekarang dan hapus log audit lama.',
];

export function AiConciergePanel({
  open,
  onClose,
  triggerReason,
  date,
  resourceType,
  requestedStartTime,
  requestedEndTime,
  durationMinutes,
  meetingType,
  requesterUnit,
  onApplyOption,
}: AiConciergePanelProps) {
  const [question, setQuestion] = useState(
    'Berikan alternatif jadwal terbaik sesuai ketersediaan dan aturan operasional.',
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiConciergeResponse | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);

  if (!open) return null;

  const handleAsk = async (customPrompt?: string) => {
    const promptToSend = (customPrompt ?? question).trim();
    if (customPrompt) {
      setQuestion(customPrompt);
    }
    setLoading(true);
    setError(null);
    try {
      const response = await askAiConcierge({
        date,
        resourceType,
        requestedStartTime,
        requestedEndTime,
        durationMinutes,
        meetingType,
        requesterUnit,
        userQuestion: promptToSend,
      });
      setResult(response);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat saran alternatif AI.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyWa = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-concierge-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-blue-800">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Agen AI Ringan (Guardrailed Concierge · Hanya Menyarankan)</span>
            </div>
            <h2
              id="ai-concierge-title"
              className="text-lg font-semibold text-slate-900 mt-1"
            >
              Saran Alternatif Jadwal &amp; Pengajuan
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Pemicu: {triggerReason} · {RESOURCE_LABEL[resourceType]} ·{' '}
              {formatWibDateShort(date)} ({requestedStartTime}–{requestedEndTime} WIB)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-200/70 transition-colors"
            aria-label="Tutup panel saran AI"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div className="border border-slate-200 rounded-md p-3.5 bg-slate-50 text-xs text-slate-700 space-y-1">
            <p className="font-semibold text-slate-900">
              Batasan Keamanan Agen AI (Guardrail):
            </p>
            <p>
              Agen AI hanya membaca status slot dan jumlah akun Zoom (tanpa nomor WA,
              catatan bayar, atau judul rapat sensitif). Agen tidak mengunci jadwal,
              tidak menyetujui pembayaran, tidak mengubah log audit, dan tidak menimpa
              jadwal terkonfirmasi.
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="ai-question-input"
              className="block text-sm font-medium text-slate-800"
            >
              Pertanyaan atau Kebutuhan Rapat Anda
            </label>
            <textarea
              id="ai-question-input"
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              placeholder="Contoh: Rapat ini mendesak dengan tamu eksternal, adakah slot kosong atau alternatif Zoom?"
            />

            <div className="flex flex-wrap gap-2 pt-1">
              {QUICK_PROMPTS.map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleAsk(q)}
                  disabled={loading}
                  className="text-left text-xs px-2.5 py-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors disabled:opacity-50"
                >
                  {idx === 2 ? 'Uji Guardrail: ' : 'Skenario: '}
                  {q}
                </button>
              ))}
            </div>

            <div className="pt-2 flex items-center justify-end">
              <button
                type="button"
                onClick={() => handleAsk()}
                disabled={loading || !question.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Menganalisis Jadwal...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Dapatkan Saran Alternatif</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="border border-red-200 bg-red-50 rounded-md p-4 text-sm text-red-800">
              <p className="font-semibold">Gagal Memproses Permintaan AI</p>
              <p className="mt-1 text-xs">{error}</p>
            </div>
          )}

          {result && (
            <div className="space-y-4 border-t border-slate-200 pt-4">
              {result.status === 'REFUSED_GUARDRAIL' ? (
                <div className="border border-red-300 bg-red-50 rounded-md p-4 space-y-2">
                  <div className="flex items-center gap-2 text-red-900 font-semibold text-sm">
                    <ShieldX className="w-4 h-4 shrink-0" />
                    <span>Permintaan Ditolak oleh Guardrail Sistem</span>
                  </div>
                  <p className="text-sm text-red-800 leading-relaxed">
                    {result.summary}
                  </p>
                  {result.guardrailNotice && (
                    <p className="text-xs text-red-700 font-medium">
                      Tindakan Lanjut: {result.guardrailNotice}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-3.5">
                    {result.summary}
                  </div>

                  {result.options.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-700">
                        Opsi Rekomendasi (Pilih untuk mengisi form, lalu kirim manual)
                      </h3>
                      {result.options.map((opt, idx) => (
                        <div
                          key={idx}
                          className="border border-slate-200 rounded-md p-4 bg-white flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-slate-900">
                                {opt.title}
                              </span>
                              <span className="text-xs font-mono text-slate-500">
                                · {opt.category}
                              </span>
                            </div>
                            <p className="text-sm text-slate-700">
                              {opt.description}
                            </p>
                            {(opt.suggestedDate || opt.suggestedStartTime) && (
                              <p className="text-xs font-mono tabular-nums text-blue-800 pt-0.5">
                                Usulan:{' '}
                                {opt.suggestedResourceType
                                  ? RESOURCE_LABEL[opt.suggestedResourceType]
                                  : RESOURCE_LABEL[resourceType]}{' '}
                                · {opt.suggestedDate || date}{' '}
                                {opt.suggestedStartTime && opt.suggestedEndTime
                                  ? `(${opt.suggestedStartTime}–${opt.suggestedEndTime} WIB)`
                                  : ''}
                              </p>
                            )}
                            {opt.requiresConfirmationNote && (
                              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 mt-1.5">
                                Catatan Wajib: {opt.requiresConfirmationNote}
                              </p>
                            )}
                          </div>

                          {(opt.suggestedDate ||
                            opt.suggestedStartTime ||
                            opt.suggestedResourceType) && (
                            <button
                              type="button"
                              onClick={() => {
                                onApplyOption(opt);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                            >
                              <span>
                                {opt.suggestedResourceType === 'ZOOM_BERBAYAR'
                                  ? 'Pilih Zoom Berbayar'
                                  : 'Isi ke Form'}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {result.waDraft && (
                    <div className="border border-slate-200 rounded-md p-4 bg-slate-50 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          Draf Pesan WhatsApp ke Admin (Zoom Berbayar)
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyWa(result.waDraft || '')}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                        >
                          {copiedWa ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Salin Draf</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans bg-white border border-slate-200 rounded p-3">
                        {result.waDraft}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
