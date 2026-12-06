// Mirrors the isolated retry executor allowlist enforced by the admin RPC.
// Keep this UI check aligned with public.tourne_request_stage_retry.
export const RETRYABLE_STAGE_KEYS = new Set([
  'visual_qa', 'voice_intro', 'tts', 'speech_qa', 'audio_assembly',
  'package', 'release_candidate', 'reader_qa', 'publish', 'smoke_test',
  'metadata_extract', 'ocr',
]);

export function retryUnavailableReason(stageKey, bookStatus) {
  if (!RETRYABLE_STAGE_KEYS.has(stageKey)) {
    return 'Cette étape ne dispose pas encore d’un exécuteur de relance isolé.';
  }
  if (bookStatus === 'published' && stageKey === 'ocr') {
    return 'L’OCR ne peut pas être relancé directement sur un livre déjà publié.';
  }
  if (bookStatus === 'published' && stageKey === 'metadata_extract') {
    return 'Les métadonnées ne peuvent pas être relancées directement sur un livre déjà publié.';
  }
  return '';
}
