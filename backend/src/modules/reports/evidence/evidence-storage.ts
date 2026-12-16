import type { Readable } from 'node:stream';

import type { EvidenceImage } from './evidence-image.service.js';

export const EVIDENCE_STORAGE = Symbol('EVIDENCE_STORAGE');

export interface EvidenceStorage {
  store(key: string, file: EvidenceImage): Promise<void>;
  retrieve(key: string): Promise<{ stream: Readable; size: number } | null>;
  remove(key: string): Promise<void>;
}
