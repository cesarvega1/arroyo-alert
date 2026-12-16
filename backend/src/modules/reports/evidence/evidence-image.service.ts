import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import sharp from 'sharp';

import {
  EVIDENCE_IMAGE_MIME,
  MAX_EVIDENCE_BYTES,
  MAX_EVIDENCE_IMAGE_DIMENSION,
  MAX_EVIDENCE_IMAGE_PIXELS,
} from './evidence.constants.js';
import type {
  EvidenceImageFormat,
  EvidenceMimeType,
} from './evidence.constants.js';

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

export interface EvidenceUpload {
  buffer: Buffer;
  mimetype: string;
}

export interface EvidenceImage {
  buffer: Buffer;
  mimeType: EvidenceMimeType;
}

@Injectable()
export class EvidenceImageService {
  async process(
    file: EvidenceUpload | undefined,
    signal?: AbortSignal,
  ): Promise<EvidenceImage> {
    signal?.throwIfAborted();
    if (!Buffer.isBuffer(file?.buffer) || !file.buffer.length) {
      throw new BadRequestException('Provide one image in the file field');
    }
    if (file.buffer.length > MAX_EVIDENCE_BYTES) {
      throw new PayloadTooLargeException('Evidence must be at most 5 MiB');
    }

    const format = this.detectFormat(file.buffer);
    if (
      !format ||
      EVIDENCE_IMAGE_MIME[format] !== file.mimetype.toLowerCase()
    ) {
      throw new UnsupportedMediaTypeException(
        'Evidence must match its declared JPEG, PNG or WebP format',
      );
    }

    const image = sharp(file.buffer, {
      failOn: 'warning',
      limitInputPixels: MAX_EVIDENCE_IMAGE_PIXELS,
    });
    const metadata = await image.metadata().catch((cause: unknown) => {
      throw new BadRequestException(
        'Malformed image or image dimensions exceed the limit',
        { cause },
      );
    });
    signal?.throwIfAborted();
    if (metadata.format !== format) {
      throw new UnsupportedMediaTypeException('Evidence image format mismatch');
    }
    if (
      !metadata.width ||
      !metadata.height ||
      metadata.width > MAX_EVIDENCE_IMAGE_DIMENSION ||
      metadata.height > MAX_EVIDENCE_IMAGE_DIMENSION ||
      metadata.width * metadata.height > MAX_EVIDENCE_IMAGE_PIXELS
    ) {
      throw new BadRequestException(
        'Evidence image dimensions exceed the limit',
      );
    }
    if ((metadata.pages ?? 1) > 1) {
      throw new BadRequestException('Animated evidence is unsupported');
    }

    const { data, info } = await image
      .autoOrient()
      .timeout({ seconds: 5 })
      .toFormat(format)
      .toBuffer({ resolveWithObject: true })
      .catch((cause: unknown) => {
        throw new BadRequestException('Evidence image could not be decoded', {
          cause,
        });
      });
    signal?.throwIfAborted();
    if (data.length > MAX_EVIDENCE_BYTES) {
      throw new PayloadTooLargeException(
        'Processed evidence must be at most 5 MiB',
      );
    }
    if (info.format !== format) {
      throw new UnsupportedMediaTypeException('Evidence image format mismatch');
    }
    return { buffer: data, mimeType: EVIDENCE_IMAGE_MIME[format] };
  }

  private detectFormat(buffer: Buffer): EvidenceImageFormat | undefined {
    if (buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE))
      return 'png';
    if (buffer.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE))
      return 'jpeg';
    if (
      buffer.toString('latin1', 0, 4) === 'RIFF' &&
      buffer.toString('latin1', 8, 12) === 'WEBP'
    )
      return 'webp';
    return undefined;
  }
}
