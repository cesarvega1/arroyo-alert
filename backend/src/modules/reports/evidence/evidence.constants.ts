export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
export const MAX_EVIDENCE_REQUEST_BYTES = MAX_EVIDENCE_BYTES + 64 * 1024;
export const MAX_EVIDENCES_PER_REPORT = 5;
export const MAX_CONCURRENT_EVIDENCE_UPLOADS = 4;
export const MAX_EVIDENCE_IMAGE_DIMENSION = 4096;
export const MAX_EVIDENCE_IMAGE_PIXELS = 12_000_000;

export const EVIDENCE_IMAGE_MIME = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} as const;

export type EvidenceImageFormat = keyof typeof EVIDENCE_IMAGE_MIME;
export type EvidenceMimeType =
  (typeof EVIDENCE_IMAGE_MIME)[EvidenceImageFormat];

export function isEvidenceMimeType(value: string): value is EvidenceMimeType {
  return Object.values(EVIDENCE_IMAGE_MIME).some((mime) => mime === value);
}
