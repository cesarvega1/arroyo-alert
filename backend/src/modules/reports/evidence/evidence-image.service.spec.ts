import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  EVIDENCE_IMAGE_MIME,
  MAX_EVIDENCE_BYTES,
} from './evidence.constants.js';
import { EvidenceImageService } from './evidence-image.service.js';

describe('EvidenceImageService', () => {
  const processor = new EvidenceImageService();
  const image = (width = 12, height = 8) =>
    sharp({ create: { width, height, channels: 3, background: '#aabbcc' } });

  it.each(['jpeg', 'png', 'webp'] as const)(
    'decodes and re-encodes %s',
    async (format) => {
      const input = await image().toFormat(format).toBuffer();
      const result = await processor.process({
        buffer: input,
        mimetype: EVIDENCE_IMAGE_MIME[format],
      });
      expect(result.mimeType).toBe(EVIDENCE_IMAGE_MIME[format]);
      await expect(sharp(result.buffer).metadata()).resolves.toMatchObject({
        format,
        width: 12,
        height: 8,
      });
    },
  );

  it('strips EXIF including GPS metadata and applies image orientation', async () => {
    const input = await image()
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExifMerge({
        IFD0: { Artist: 'Private photographer' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 58/1 7/1' },
      })
      .toBuffer();
    const original = await sharp(input).metadata();
    expect(original.exif).toBeInstanceOf(Buffer);
    expect(original.orientation).toBe(6);
    const result = await processor.process({
      buffer: input,
      mimetype: 'image/jpeg',
    });
    const processed = await sharp(result.buffer).metadata();
    expect(processed).toMatchObject({ width: 8, height: 12 });
    expect(processed.exif).toBeUndefined();
    expect(processed.xmp).toBeUndefined();
  });

  it('rejects spoofed MIME declarations and unsupported formats before decoding', async () => {
    const buffer = await image().png().toBuffer();
    await expect(
      processor.process({ buffer, mimetype: 'image/jpeg' }),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
    await expect(
      processor.process({
        buffer: Buffer.from('unsupported image data'),
        mimetype: 'image/png',
      }),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
  });

  it.each([
    [4097, 1],
    [3500, 3500],
  ])(
    'rejects excessive image dimensions of %i by %i',
    async (width, height) => {
      const buffer = await image(width, height).png().toBuffer();
      await expect(
        processor.process({ buffer, mimetype: 'image/png' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('rejects a malformed JPEG with a valid signature', async () => {
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    await expect(
      processor.process({ buffer, mimetype: 'image/jpeg' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects animated WebP content', async () => {
    const frames = Buffer.concat([Buffer.alloc(12, 24), Buffer.alloc(12, 228)]);
    const input = await sharp(frames, {
      raw: { width: 2, height: 4, channels: 3, pageHeight: 2 },
    })
      .webp()
      .toBuffer();
    await expect(sharp(input).metadata()).resolves.toMatchObject({ pages: 2 });
    await expect(
      processor.process({ buffer: input, mimetype: 'image/webp' }),
    ).rejects.toThrow('Animated evidence is unsupported');
  });

  it('rejects an oversized upload before inspecting image contents', async () => {
    await expect(
      processor.process({
        buffer: Buffer.alloc(MAX_EVIDENCE_BYTES + 1),
        mimetype: 'image/jpeg',
      }),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
  });
});
