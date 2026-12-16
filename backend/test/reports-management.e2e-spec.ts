import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { Server } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/config/configuration/setup-app.js';
import { seedSecurity } from '../src/database/seeds/security.seed.js';
import { AuthorizationService } from '../src/modules/auth/services/authorization.service.js';
import { TokenService } from '../src/modules/auth/services/token.service.js';
import { IncidentCategory } from '../src/modules/incident-categories/entities/incident-category.entity.js';
import { PermissionName } from '../src/modules/permissions/enums/permission-name.enum.js';
import type { PaginatedReportsResponseDto } from '../src/modules/reports/dto/report-response.dto.js';
import { ReportEvidence } from '../src/modules/reports/entities/report-evidence.entity.js';
import { Report } from '../src/modules/reports/entities/report.entity.js';
import { ReportSeverity } from '../src/modules/reports/enums/report-severity.enum.js';
import { ReportVerificationStatus } from '../src/modules/reports/enums/report-verification-status.enum.js';
import {
  EVIDENCE_IMAGE_MIME,
  MAX_EVIDENCE_BYTES,
  MAX_EVIDENCE_REQUEST_BYTES,
} from '../src/modules/reports/evidence/evidence.constants.js';
import type { EvidenceResponseDto } from '../src/modules/reports/evidence/evidence-response.dto.js';
import { EVIDENCE_STORAGE } from '../src/modules/reports/evidence/evidence-storage.js';
import type { EvidenceStorage } from '../src/modules/reports/evidence/evidence-storage.js';
import { EvidenceImageService } from '../src/modules/reports/evidence/evidence-image.service.js';
import { ReportEvidenceService } from '../src/modules/reports/evidence/report-evidence.service.js';
import { Role } from '../src/modules/roles/entities/role.entity.js';
import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';
import { User } from '../src/modules/users/entities/user.entity.js';
import { deferred } from './helpers/deferred.js';

const REPORTS = '/api/v1/reports';
const CATEGORY_IDS = [randomUUID(), randomUUID(), randomUUID()];
const DESCRIPTION = 'Water is covering the street.';
const STAMP = new Date('2026-12-16T12:00:00Z');
const LOCATION = { type: 'Point', coordinates: [-74.7813, 10.9685] } as const;

describe('Report management and evidence (e2e)', () => {
  let app: INestApplication<Server>;
  let data: DataSource;
  let server: Server;
  let storage: EvidenceStorage;
  let roles: Record<'citizen' | 'moderator', string>;
  let owner: string;
  let other: string;
  let moderator: string;
  let tokens: Record<'owner' | 'other' | 'moderator', string>;
  let safeToClean = false;
  let ownedUsers: string[] = [];
  let images: Record<'jpeg' | 'png' | 'webp', Buffer>;

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test')
      throw new Error('Unsafe testing environment');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<INestApplication<Server>>();
    setupApp(app);
    await app.listen(0, '127.0.0.1');
    server = app.getHttpServer();
    data = app.get(DataSource);
    storage = app.get<EvidenceStorage>(EVIDENCE_STORAGE);
    const [identity] = await data.query<
      { database: string; username: string }[]
    >('SELECT current_database() AS database, current_user AS username');
    if (
      identity?.database !== 'arroyo_alert_test' ||
      identity.username !== 'arroyo_test'
    ) {
      throw new Error('Unsafe testing database connection');
    }

    await seedSecurity(data);
    roles = {
      citizen: (
        await data.manager.findOneByOrFail(Role, { name: RoleName.CITIZEN })
      ).id,
      moderator: (
        await data.manager.findOneByOrFail(Role, { name: RoleName.MODERATOR })
      ).id,
    };
    await data.manager.insert(
      IncidentCategory,
      CATEGORY_IDS.map((id, index) => ({
        id,
        name: `MANAGEMENT_${id}`,
        isActive: index !== 2,
      })),
    );
    safeToClean = true;

    const photo = sharp({
      create: { width: 16, height: 12, channels: 3, background: '#aa8844' },
    });
    const [jpeg, png, webp] = await Promise.all([
      photo
        .clone()
        .jpeg()
        .withExif({
          IFD0: { Artist: 'Private Fixture' },
          IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 58/1 7/1' },
        })
        .toBuffer(),
      photo.clone().png().toBuffer(),
      photo.clone().webp().toBuffer(),
    ]);
    images = { jpeg, png, webp };
  });

  beforeEach(async () => {
    owner = randomUUID();
    other = randomUUID();
    moderator = randomUUID();
    ownedUsers = [owner, other, moderator];
    await data.manager.insert(
      User,
      ownedUsers.map((id) => ({
        id,
        roleId: id === moderator ? roles.moderator : roles.citizen,
        fullName: 'Management API Fixture',
        email: `${id}@example.test`,
        passwordHash: 'test-only-password-hash',
      })),
    );
    const tokenService = app.get(TokenService);
    const [ownerToken, otherToken, moderatorToken] = await Promise.all(
      ownedUsers.map((id) => tokenService.generateAccessToken(id)),
    );
    tokens = {
      owner: ownerToken,
      other: otherToken,
      moderator: moderatorToken,
    };
  });

  async function cleanTestUsers(): Promise<void> {
    if (!safeToClean || !ownedUsers.length) return;
    const evidences = await data.manager.findBy(ReportEvidence, {
      report: { userId: In(ownedUsers) },
    });
    await Promise.all(
      evidences.map(({ storageKey }) => storage.remove(storageKey)),
    );
    await data.transaction(async (manager) => {
      await manager.delete(Report, { userId: In(ownedUsers) });
      await manager.delete(User, { id: In(ownedUsers) });
    });
    ownedUsers = [];
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await cleanTestUsers();
  });

  afterAll(async () => {
    try {
      await cleanTestUsers();
      if (safeToClean)
        await data.manager.delete(IncidentCategory, { id: In(CATEGORY_IDS) });
    } finally {
      await app?.close();
    }
  });

  function get(path = REPORTS, acting: keyof typeof tokens = 'owner') {
    return request(server)
      .get(path)
      .set('Authorization', `Bearer ${tokens[acting]}`);
  }

  function patch(
    id: string,
    body: Record<string, unknown>,
    acting: keyof typeof tokens = 'owner',
  ) {
    return request(server)
      .patch(`${REPORTS}/${id}`)
      .set('Authorization', `Bearer ${tokens[acting]}`)
      .send(body);
  }

  function upload(
    id: string,
    options: {
      acting?: keyof typeof tokens;
      image?: Buffer;
      mime?: string;
      filename?: string;
    } = {},
  ) {
    return request(server)
      .post(`${REPORTS}/${id}/evidences`)
      .set('Authorization', `Bearer ${tokens[options.acting ?? 'owner']}`)
      .attach('file', options.image ?? images.png, {
        filename: options.filename ?? 'test.png',
        contentType: options.mime ?? 'image/png',
      });
  }

  async function report(
    overrides: Partial<
      Pick<
        Report,
        | 'userId'
        | 'categoryId'
        | 'severity'
        | 'verificationStatus'
        | 'createdAt'
      >
    > = {},
  ) {
    return data.manager.save(Report, {
      userId: owner,
      categoryId: CATEGORY_IDS[0],
      description: DESCRIPTION,
      location: { type: LOCATION.type, coordinates: [...LOCATION.coordinates] },
      ...overrides,
    });
  }

  function overridePermissions(permissions: PermissionName[]) {
    return vi
      .spyOn(app.get(AuthorizationService), 'getAuthorizationContext')
      .mockResolvedValue({
        roleId: roles.citizen,
        roleName: RoleName.CITIZEN,
        permissions,
      });
  }

  describe('Listing and detail', () => {
    it('paginates scoped reports with stable ties, totals and empty pages', async () => {
      const reports = Array.from({ length: 21 }, () => ({
        id: randomUUID(),
        userId: owner,
        categoryId: CATEGORY_IDS[0],
        description: DESCRIPTION,
        location: {
          type: LOCATION.type,
          coordinates: [...LOCATION.coordinates],
        },
        createdAt: STAMP,
      }));
      await data.manager.insert(Report, reports);
      const [mostRecent, foreign] = await Promise.all([
        report(),
        report({ userId: other }),
      ]);
      const expected = [
        mostRecent.id,
        ...reports
          .map(({ id }) => id)
          .sort()
          .reverse(),
      ];

      const first = (
        await get().expect('Cache-Control', 'no-store').expect(200)
      ).body as PaginatedReportsResponseDto;
      const second = (await get().query({ page: 2 }).expect(200))
        .body as PaginatedReportsResponseDto;
      expect(first).toMatchObject({
        page: 1,
        limit: 20,
        total: 22,
        totalPages: 2,
      });
      expect(first.items.map(({ id }) => id)).toEqual(expected.slice(0, 20));
      expect(second.items.map(({ id }) => id)).toEqual(expected.slice(20));
      expect(first.items).not.toContainEqual(
        expect.objectContaining({ id: foreign.id }),
      );
      expect(first.items[0]).not.toHaveProperty('userId');
      expect(first.items[0]).not.toHaveProperty('evidences');
      const maximum = await get().query({ limit: 100 }).expect(200);
      expect(maximum.body).toMatchObject({
        limit: 100,
        total: 22,
        totalPages: 1,
      });
      const empty = await get().query({ page: 100 }).expect(200);
      expect(empty.body).toEqual({
        items: [],
        page: 100,
        limit: 20,
        total: 22,
        totalPages: 2,
      });
      const noResults = await get()
        .query({ categoryId: randomUUID() })
        .expect(200);
      expect(noResults.body).toEqual({
        items: [],
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });
    });

    it('combines category, status and severity filters within the authorized scope', async () => {
      const [matching, foreign] = await Promise.all([
        report({
          verificationStatus: ReportVerificationStatus.VERIFIED,
          severity: ReportSeverity.HIGH,
        }),
        report({
          userId: other,
          verificationStatus: ReportVerificationStatus.VERIFIED,
          severity: ReportSeverity.HIGH,
        }),
        report({
          categoryId: CATEGORY_IDS[1],
          verificationStatus: ReportVerificationStatus.VERIFIED,
          severity: ReportSeverity.HIGH,
        }),
        report({
          verificationStatus: ReportVerificationStatus.REJECTED,
          severity: ReportSeverity.HIGH,
        }),
        report({
          verificationStatus: ReportVerificationStatus.VERIFIED,
          severity: ReportSeverity.LOW,
        }),
      ]);
      const filters = {
        categoryId: CATEGORY_IDS[0],
        verificationStatus: 'VERIFIED',
        severity: 'HIGH',
      };
      const own = await get().query(filters).expect(200);
      expect(own.body).toMatchObject({
        items: [{ id: matching.id }],
        total: 1,
      });
      const staff = (await get(REPORTS, 'moderator').query(filters).expect(200))
        .body as PaginatedReportsResponseDto;
      expect(staff.total).toBe(2);
      expect(staff.items.map(({ id }) => id)).toEqual(
        expect.arrayContaining([matching.id, foreign.id]),
      );
      for (const [key, value] of Object.entries(filters)) {
        const filtered = await get()
          .query({ [key]: value })
          .expect(200);
        expect(filtered.body).toMatchObject({ total: 3 });
      }
    });

    it.each([
      { page: 0 },
      { page: 101 },
      { limit: 101 },
      { limit: '1e1' },
      { categoryId: 'invalid' },
      { ownerId: 'other' },
    ])('rejects invalid query %j', async (query) => {
      await get().query(query).expect(400);
    });

    it('serves own and moderator detail while hiding inaccessible report identifiers', async () => {
      const stored = await report();
      const ownerResponse = await get(`${REPORTS}/${stored.id}`)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      expect(ownerResponse.body).toMatchObject({
        id: stored.id,
        latitude: 10.9685,
        longitude: -74.7813,
      });
      expect(ownerResponse.body).not.toHaveProperty('userId');
      const moderator = await get(
        `${REPORTS}/${stored.id}`,
        'moderator',
      ).expect(200);
      expect(moderator.body).toEqual(ownerResponse.body);
      const inaccessible = await get(`${REPORTS}/${stored.id}`, 'other').expect(
        404,
      );
      const missing = await get(`${REPORTS}/${randomUUID()}`, 'other').expect(
        404,
      );
      expect(inaccessible.body).toEqual(missing.body);
      await get(`${REPORTS}/invalid`).expect(400);
      await get(`${REPORTS}/nearby`)
        .query({ latitude: 10.9685, longitude: -74.7813 })
        .expect(200);
    });

    it('rechecks report permissions dynamically for listing, detail and nearby', async () => {
      const stored = await report();
      const grant = overridePermissions([PermissionName.REPORTS_READ]);
      await get(`${REPORTS}/${stored.id}`).expect(200);
      await get(`${REPORTS}/${stored.id}`, 'other').expect(404);
      grant.mockResolvedValue({
        roleId: roles.citizen,
        roleName: RoleName.CITIZEN,
        permissions: [],
      });
      await get().expect(403);
      await get(`${REPORTS}/${stored.id}`).expect(403);
      await get(`${REPORTS}/nearby`).expect(403);
      await request(server).get(REPORTS).expect(401);
    });
  });

  describe('Report updates', () => {
    it('updates only the approved fields and persists longitude first', async () => {
      const stored = await report({
        createdAt: STAMP,
        severity: ReportSeverity.LOW,
      });
      const update = {
        description: '  Water reached the nearest houses.  ',
        categoryId: CATEGORY_IDS[1],
        latitude: 11,
        longitude: -75,
      };
      const response = await patch(stored.id, update)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      expect(response.body).toMatchObject({
        ...update,
        description: update.description.trim(),
        verificationStatus: 'PENDING',
        severity: 'LOW',
        createdAt: STAMP.toISOString(),
      });
      const fromDatabase = await data.manager.findOneByOrFail(Report, {
        id: stored.id,
      });
      expect(fromDatabase.userId).toBe(owner);
      expect(fromDatabase.location).toEqual({
        type: 'Point',
        coordinates: [-75, 11],
      });
    });

    it.each([
      {},
      { userId: 'other' },
      { verificationStatus: 'VERIFIED' },
      { severity: 'HIGH' },
      { createdAt: 'today' },
      { latitude: 11 },
      { longitude: -181, latitude: 11 },
      { description: 'short' },
    ])('rejects prohibited patch %j', async (input) => {
      const stored = await report();
      await patch(stored.id, input).expect(400);
    });

    it('requires an active category when changing it and preserves category on failure', async () => {
      const stored = await report();
      await patch(stored.id, { categoryId: CATEGORY_IDS[2] }).expect(404);
      await patch(stored.id, { categoryId: randomUUID() }).expect(404);
      await expect(
        data.manager.findOneBy(Report, { id: stored.id }),
      ).resolves.toMatchObject({ categoryId: stored.categoryId });
    });

    it('requires update permission and ownership even for moderators', async () => {
      const stored = await report();
      const denied = await patch(
        stored.id,
        { description: DESCRIPTION },
        'other',
      ).expect(404);
      const missing = await patch(
        randomUUID(),
        { description: DESCRIPTION },
        'moderator',
      ).expect(404);
      expect(denied.body).toEqual(missing.body);
      await patch(stored.id, { description: DESCRIPTION }, 'moderator').expect(
        404,
      );
      overridePermissions([PermissionName.REPORTS_READ_OWN]);
      await patch(stored.id, { description: DESCRIPTION }).expect(403);
    });

    it.each([
      ReportVerificationStatus.UNDER_REVIEW,
      ReportVerificationStatus.VERIFIED,
      ReportVerificationStatus.REJECTED,
    ])('rejects edits in state %s', async (verificationStatus) => {
      const stored = await report({ verificationStatus });
      await patch(stored.id, { description: DESCRIPTION }).expect(409);
    });

    it('observes a concurrent verification transition that acquires the row lock first', async () => {
      const stored = await report();
      const runner = data.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        const [locker] = await runner.manager.query<{ pid: number }[]>(
          'SELECT pg_backend_pid() AS pid',
        );
        await runner.manager.update(Report, stored.id, {
          verificationStatus: ReportVerificationStatus.UNDER_REVIEW,
        });
        const response = patch(stored.id, {
          description: 'The water level is rising.',
        }).then((result) => result);
        let blocked = false;
        try {
          for (let attempt = 0; attempt < 40 && !blocked; attempt++) {
            const [waiter] = await data.query<{ blocked: boolean }[]>(
              'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS blocked',
              [locker.pid],
            );
            blocked = waiter.blocked;
            if (!blocked) await setTimeout(25);
          }
          await runner.commitTransaction();
        } finally {
          if (runner.isTransactionActive) await runner.rollbackTransaction();
          expect((await response).status).toBe(409);
        }
        expect(blocked).toBe(true);
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
      }
      await expect(
        data.manager.findOneBy(Report, { id: stored.id }),
      ).resolves.toMatchObject({
        description: DESCRIPTION,
        verificationStatus: 'UNDER_REVIEW',
      });
    });
  });

  describe('Private report evidence', () => {
    it.each(['jpeg', 'png', 'webp'] as const)(
      'stores %s under a server-generated key and streams normalized bytes',
      async (format) => {
        const stored = await report();
        const mime = EVIDENCE_IMAGE_MIME[format];
        const created = (
          await upload(stored.id, {
            image: images[format],
            filename: `customer-name.${format}`,
            mime,
          }).expect(201)
        ).body as EvidenceResponseDto;
        const persisted = await data.manager.findOneByOrFail(ReportEvidence, {
          id: created.id,
        });
        expect(persisted.storageKey).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        );
        expect(created).toEqual({
          id: persisted.id,
          reportId: stored.id,
          mimeType: mime,
          fileSize: persisted.fileSize,
          createdAt: persisted.createdAt.toISOString(),
        });
        const listing = await get(`${REPORTS}/${stored.id}/evidences`)
          .expect('Cache-Control', 'private, no-store')
          .expect(200);
        expect(listing.body).toEqual([created]);
        const streamed = await get(
          `${REPORTS}/${stored.id}/evidences/${created.id}`,
        )
          .expect('Content-Type', mime)
          .expect('X-Content-Type-Options', 'nosniff')
          .expect('Cache-Control', 'private, no-store')
          .expect(200);
        expect(streamed.headers['content-length']).toBe(persisted.fileSize);
        const metadata = await sharp(streamed.body as Buffer).metadata();
        expect(metadata.format).toBe(format);
        expect(metadata.exif).toBeUndefined();
      },
    );

    it('rejects malformed images, spoofed MIME and unsupported formats', async () => {
      const stored = await report();
      await upload(stored.id, {
        image: Buffer.from([0xff, 0xd8, 0xff, 0x00]),
        mime: 'image/jpeg',
      }).expect(400);
      await upload(stored.id, { image: images.png, mime: 'image/jpeg' }).expect(
        415,
      );
      await upload(stored.id, {
        image: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
        mime: 'image/svg+xml',
      }).expect(415);
      const large = await sharp({
        create: { width: 4097, height: 1, channels: 3, background: '#334455' },
      })
        .png()
        .toBuffer();
      await upload(stored.id, { image: large }).expect(400);
      await expect(
        data.manager.countBy(ReportEvidence, { reportId: stored.id }),
      ).resolves.toBe(0);
    });

    it('enforces size, file count and multipart limits before storing files', async () => {
      const stored = await report();
      await upload(stored.id, {
        image: Buffer.alloc(MAX_EVIDENCE_BYTES + 1),
      }).expect(413);
      await upload(stored.id, {
        image: Buffer.alloc(MAX_EVIDENCE_REQUEST_BYTES + 1),
      }).expect(413);
      await request(server)
        .post(`${REPORTS}/${stored.id}/evidences`)
        .set('Authorization', `Bearer ${tokens.owner}`)
        .attach('file', images.png, 'one.png')
        .attach('file', images.png, 'two.png')
        .expect(400);
      await request(server)
        .post(`${REPORTS}/${stored.id}/evidences`)
        .set('Authorization', `Bearer ${tokens.owner}`)
        .send({ file: 'not multipart' })
        .expect(415);
    });

    it('uses ownership, state and permission before processing uploads', async () => {
      const owned = await report();
      const reviewed = await report({
        verificationStatus: ReportVerificationStatus.UNDER_REVIEW,
      });
      await upload(owned.id, {
        acting: 'moderator',
        image: Buffer.from('invalid'),
      }).expect(404);
      await upload(owned.id, { acting: 'other' }).expect(404);
      await upload(reviewed.id, { image: Buffer.from('invalid') }).expect(409);
      overridePermissions([PermissionName.REPORTS_READ_OWN]);
      await upload(owned.id).expect(403);
      await request(server)
        .post(`${REPORTS}/${owned.id}/evidences`)
        .attach('file', images.png, 'test.png')
        .expect(401);
    });

    it('enforces the five-image limit across simultaneous uploads', async () => {
      const stored = await report();
      for (let index = 0; index < 4; index++)
        await upload(stored.id).expect(201);
      const outcomes = await Promise.all([
        upload(stored.id),
        upload(stored.id),
      ]);
      expect(
        outcomes.map(({ status }) => status).sort((a, b) => a - b),
      ).toEqual([201, 409]);
      await upload(stored.id).expect(409);
      await expect(
        data.manager.countBy(ReportEvidence, { reportId: stored.id }),
      ).resolves.toBe(5);
    });

    it('limits uploads per authenticated account without sharing the quota across accounts', async () => {
      const stored = await report();
      const peer = await report({ userId: other });
      for (let index = 0; index < 12; index++)
        await upload(stored.id, { image: Buffer.from('unsupported') }).expect(
          415,
        );
      await upload(stored.id).expect(429);
      await upload(peer.id, { acting: 'other' }).expect(201);
    });

    it('enforces the total byte budget for a chunked multipart request', async () => {
      const stored = await report();
      const process = vi.spyOn(app.get(EvidenceImageService), 'process');
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Expected a listening test server');
      const boundary = 'test-evidence-boundary';
      const envelope = Buffer.concat([
        Buffer.alloc(MAX_EVIDENCE_REQUEST_BYTES + 1, 0x20),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const status = await new Promise<number | undefined>(
        (resolve, reject) => {
          const client = httpRequest(
            {
              hostname: '127.0.0.1',
              port: address.port,
              method: 'POST',
              path: `${REPORTS}/${stored.id}/evidences`,
              headers: {
                authorization: `Bearer ${tokens.owner}`,
                'content-type': `multipart/form-data; boundary=${boundary}`,
                'transfer-encoding': 'chunked',
              },
            },
            (response) => {
              response.resume();
              resolve(response.statusCode);
            },
          );
          client.on('error', reject);
          client.setTimeout(2000, () =>
            client.destroy(new Error('Chunked upload timed out')),
          );
          client.end(envelope);
        },
      );
      expect(status).toBe(413);
      expect(process.mock.calls.length).toBe(0);
      await expect(
        data.manager.countBy(ReportEvidence, { reportId: stored.id }),
      ).resolves.toBe(0);
    });

    it('rejects a malformed multipart body and leaves the parser available without decoding the file', async () => {
      const stored = await report();
      const process = vi.spyOn(app.get(EvidenceImageService), 'process');
      const path = `${REPORTS}/${stored.id}/evidences`;
      await request(server)
        .post(path)
        .set('Authorization', `Bearer ${tokens.owner}`)
        .set('Content-Type', 'multipart/form-data; boundary=malformed-fixture')
        .send(
          '--malformed-fixture\r\nContent-Disposition: form-data; name="file"; filename="fixture.png"\r\nContent-Type: image/png\r\n\r\n',
        )
        .expect(400);
      expect(process.mock.calls.length).toBe(0);
      await upload(stored.id).expect(201);
    });

    it('does not store evidence after the client disconnects during image processing', async () => {
      const stored = await report();
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Expected a listening test server');
      const processing = deferred<void>();
      const resume = deferred<void>();
      const completed = deferred<void>();
      const disconnected = deferred<void>();
      vi.spyOn(app.get(EvidenceImageService), 'process').mockImplementationOnce(
        async () => {
          processing.resolve();
          await resume.promise;
          return { buffer: images.png, mimeType: 'image/png' };
        },
      );
      const evidence = app.get(ReportEvidenceService);
      const persist = evidence.upload.bind(evidence);
      vi.spyOn(evidence, 'upload').mockImplementationOnce(async (...args) => {
        try {
          return await persist(...args);
        } finally {
          completed.resolve();
        }
      });
      const store = vi.spyOn(storage, 'store');
      server.once('request', (_request, response) =>
        response.once('close', () => disconnected.resolve()),
      );
      const boundary = 'evidence-disconnect-fixture';
      const body = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fixture.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        images.png,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const client = httpRequest({
        hostname: '127.0.0.1',
        port: address.port,
        method: 'POST',
        path: `${REPORTS}/${stored.id}/evidences`,
        headers: {
          authorization: `Bearer ${tokens.owner}`,
          'content-type': `multipart/form-data; boundary=${boundary}`,
          'content-length': body.length,
        },
      });
      client.once('error', () => {
        /* The test closes this connection deliberately. */
      });
      client.end(body);
      try {
        await processing.promise;
        client.destroy();
        await disconnected.promise;
      } finally {
        resume.resolve();
        client.destroy();
      }
      await completed.promise;
      expect(store.mock.calls.length).toBe(0);
      await expect(
        data.manager.countBy(ReportEvidence, { reportId: stored.id }),
      ).resolves.toBe(0);
    });

    it('rechecks the report state after storing bytes and cleans rejected evidence', async () => {
      const stored = await report();
      const originalStore = storage.store.bind(storage);
      const store = vi
        .spyOn(storage, 'store')
        .mockImplementationOnce(async (key, image) => {
          await originalStore(key, image);
          await data.manager.update(Report, stored.id, {
            verificationStatus: ReportVerificationStatus.UNDER_REVIEW,
          });
        });
      await upload(stored.id).expect(409);
      await expect(
        storage.retrieve(store.mock.calls[0][0]),
      ).resolves.toBeNull();
      await expect(
        data.manager.countBy(ReportEvidence, { reportId: stored.id }),
      ).resolves.toBe(0);
    });

    it('checks the report and evidence IDs together and preserves scoped retrieval', async () => {
      const [first, second] = await Promise.all([report(), report()]);
      const created = (await upload(first.id).expect(201))
        .body as EvidenceResponseDto;
      await get(`${REPORTS}/${second.id}/evidences/${created.id}`).expect(404);
      await get(
        `${REPORTS}/${first.id}/evidences/${created.id}`,
        'other',
      ).expect(404);
      await get(`${REPORTS}/${first.id}/evidences`, 'other').expect(404);
      await get(
        `${REPORTS}/${first.id}/evidences/${created.id}`,
        'moderator',
      ).expect(200);
      overridePermissions([]);
      await get(`${REPORTS}/${first.id}/evidences/${created.id}`).expect(403);
    });

    it('removes the stored file when the database transaction fails', async () => {
      const stored = await report();
      const write = vi.spyOn(storage, 'store');
      const remove = vi.spyOn(storage, 'remove');
      vi.spyOn(data, 'transaction').mockRejectedValueOnce(
        new Error('private database detail'),
      );
      const response = await upload(stored.id).expect(500);
      const [key] = write.mock.calls[0];
      expect(remove).toHaveBeenCalledWith(key);
      await expect(storage.retrieve(key)).resolves.toBeNull();
      expect(response.text).not.toContain('private database detail');
      await expect(
        data.manager.countBy(ReportEvidence, { reportId: stored.id }),
      ).resolves.toBe(0);
    });

    it('does not create metadata when storage fails and returns a safe error for a missing file', async () => {
      const stored = await report();
      vi.spyOn(storage, 'store').mockRejectedValueOnce(
        new Error('private filesystem path'),
      );
      const failed = await upload(stored.id).expect(500);
      expect(failed.text).not.toContain('private filesystem path');
      await expect(
        data.manager.countBy(ReportEvidence, { reportId: stored.id }),
      ).resolves.toBe(0);
      const created = (await upload(stored.id).expect(201))
        .body as EvidenceResponseDto;
      const evidence = await data.manager.findOneByOrFail(ReportEvidence, {
        id: created.id,
      });
      await storage.remove(evidence.storageKey);
      const missing = await get(
        `${REPORTS}/${stored.id}/evidences/${evidence.id}`,
      ).expect(404);
      expect(missing.text).not.toContain(evidence.storageKey);
    });
  });
});
