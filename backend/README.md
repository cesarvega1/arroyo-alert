# ARROYO ALERT — Backend API

REST API for citizen reporting, flood monitoring, incident management and real-time alerts in Barranquilla, Colombia.

## Technology Stack

- Node.js 24
- NestJS 12
- TypeScript
- TypeORM
- PostgreSQL 16
- PostGIS 3.7
- Zod
- Argon2id
- JSON Web Tokens (JWT)
- Cookie Parser
- Vitest
- Supertest
- Docker
- GitHub Actions

## Installation

```bash
npm ci
```

## Environment Configuration

Create the local environment files using the provided templates:

- `.env.example` → `.env`
- `.env.test.example` → `.env.test`

Match the backend connection settings to the corresponding service in `infrastructure/.env`.

| Backend file | Password source in `infrastructure/.env` |
|---|---|
| `backend/.env` | `DB_PASSWORD` for the development database |
| `backend/.env.test` | `TEST_DB_PASSWORD` for the isolated testing database |

Set `DB_PASSWORD` in each backend file. Match its `DB_USER`, `DB_NAME`, and
`DB_PORT` to the same service.

Generate a JWT access secret with 64 random bytes encoded as hexadecimal:

```bash
openssl rand -hex 64
```

Use independent JWT secrets for each environment.

Set the generated value as `JWT_ACCESS_SECRET` in the corresponding local environment file.

Never commit real environment files or secret values.

### Authentication Configuration

| Variable | Default | Description |
|---|---|---|
| JWT_ACCESS_SECRET | Required | 128-character hexadecimal secret |
| JWT_ACCESS_EXPIRES_IN | 900 | Access token lifetime in seconds |
| JWT_ISSUER | Required | JWT issuer |
| JWT_AUDIENCE | Required | JWT audience |
| REFRESH_TOKEN_EXPIRES_IN | 604800 | Absolute session lifetime in seconds |

Access token expiration must be between 60 and 900 seconds.

Refresh token expiration must be between 86400 and 604800 seconds.

## Database Environments

| Environment | Database | Port |
|---|---|---|
| Development | arroyo_alert | 5434 |
| Testing | arroyo_alert_test | 5435 |

Testing database isolation is enforced through Zod configuration validation and database identity verification.

## Database Migrations

```bash
npm run migration:show
npm run migration:run
npm run migration:show:test
npm run migration:run:test
```

Create a migration:

```bash
npm run migration:create -- src/database/migrations/MigrationName
```

Automatic schema synchronization is disabled. All database schema changes must be managed through migrations.

The refresh token session tracking migration introduces:

- Session family identifiers.
- Replacement token references.
- Unique token hash constraints.
- Session family indexes.
- A partial unique index preventing multiple non-revoked tokens within the same family.

`1797445383627-CreateReportsTables.ts` creates `incident_categories`, `reports`,
and `report_evidences`. Report management and evidence uploads use this schema.

`1797552000000-CreateIncidents.ts` adds incidents and a nullable
`reports.incident_id`. Existing and newly submitted reports remain unassigned.
Incidents require a category, title, description, longitude-first GeoJSON point
and explicit severity. Status defaults to `OPEN`. AA-031 adds persistence only.
Report endpoints, response fields and permissions remain unchanged.

The reports database E2E suite exercises rollback and reapplication in a
transaction on `arroyo_alert_test`. Reverting this migration discards incidents
and their links while preserving reports, evidence, categories and security data.

## Incident management service (AA-032)

`IncidentsService` accepts a trusted authenticated caller separately from the
input. It checks current database permissions on every call. The module exposes
these operations internally. There are no incident HTTP routes yet.

| Method | Required permission | Allowed change |
|---|---|---|
| `create` | `incidents.create` | Start in OPEN with no resolution time |
| `update` | `incidents.update` | Edit information in OPEN or ACTIVE |
| `activate` | `incidents.update` | OPEN to ACTIVE |
| `resolve` | `incidents.resolve` | ACTIVE to RESOLVED, recording server time |
| `close` | `incidents.resolve` | RESOLVED to CLOSED, keeping the resolution time |

Creation requires all six fields below. A partial update requires at least one
field and must include both coordinates when moving the point.

| Field | Validation |
|---|---|
| `categoryId` | UUID of an active category on creation or reassignment |
| `title` | 3–150 characters after trimming |
| `description` | 10–1,000 characters after trimming |
| `severity` | LOW, MEDIUM, HIGH or CRITICAL |
| `latitude` | Number from -90 to 90 inclusive |
| `longitude` | Number from -180 to 180 inclusive |

Strict Zod schemas reject extra fields, including status, IDs managed by the
server, timestamps and report links. Responses contain the incident UUID,
the six fields above, status, ISO creation and update times, and a nullable
ISO resolution time. Changes never publish alerts or modify reports.

## Report association and spatial suggestions (AA-033)

`IncidentGroupingService` exposes three internal methods. The first argument
is always the authenticated caller, separate from the strictly validated input.

| Method after the caller argument | Required effective permissions |
|---|---|
| `suggestForReport(reportId, options)` | `reports.read`, `reports.moderate`, `incidents.read` |
| `suggestDuplicates(input)` | `incidents.read` and either `incidents.create` or `incidents.update` |
| `associate(input)` | `reports.read`, `reports.moderate`, `incidents.update` |

Report suggestions use the stored point and category of a VERIFIED, unassigned
report. Duplicate searches require a category UUID, numeric latitude (-90 to
90) and longitude (-180 to 180). An optional `excludeIncidentId` UUID omits
the incident under review. Both searches accept numeric `radiusMeters`
(default 500, greater than 0 and at most 2,000) and integer `limit` (default
20, range 1–100). These are MVP search limits without scientific validation
as flood thresholds.

Results contain only the incident ID, category ID, title, status, severity,
latitude, longitude and `distanceMeters`. Candidates must be OPEN or ACTIVE
and in the same category. Proximity alone cannot establish that two observations
describe the same event. Neither search writes data, merges incidents or blocks
creation.

After a human reviews the evidence, pass `{ reportId, incidentId, confirmed: true }`
with both UUIDs. Confirmation rechecks eligibility and enforces a fixed
2,000-meter maximum against the stored points. An authorized retry for the
same eligible pair returns the two IDs without another update. An existing
link to another incident is a conflict. Linked incidents retain their category
and position, while title, description and severity remain editable in OPEN
and ACTIVE. Controlled correction, unlinking, reassignment and report
moderation workflows are deferred.

## Database Seeders

Apply migrations before seeding. The development seed command initializes
roles, permissions, and the six initial incident categories.

```bash
npm run seed
```

Use the isolated testing database to run the same seeders for tests.

```bash
npm run seed:test
```

The category seed can be rerun safely. It inserts missing categories and
preserves existing category UUIDs, descriptions, and activation settings.

## Running the Application

```bash
npm run start:dev
```

Default API URL:

```text
http://localhost:3000/api/v1
```

If startup reports PostgreSQL authentication error `28P01`, check the server
and the password in `backend/.env` using the
[database authentication troubleshooting guide](../docs/development/getting-started.md#postgresql-authentication-failed).

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | /api/v1 | API information |
| GET | /api/v1/health | Application and database health |
| POST | /api/v1/auth/register | Citizen registration |
| POST | /api/v1/auth/login | User authentication |
| POST | /api/v1/auth/refresh | Session renewal |
| POST | /api/v1/auth/logout | Session revocation |
| GET | /api/v1/incident-categories | Active incident category catalog |
| POST | /api/v1/reports | Create a citizen report |
| GET | /api/v1/reports | Filter and paginate readable reports |
| GET | /api/v1/reports/nearby | Find reports within an authorized geographic scope |
| GET | /api/v1/reports/:id | Read one report |
| PATCH | /api/v1/reports/:id | Edit one owned pending report |
| POST | /api/v1/reports/:id/evidences | Attach an image to an owned pending report |
| GET | /api/v1/reports/:id/evidences | List evidence metadata for a readable report |
| GET | /api/v1/reports/:id/evidences/:evidenceId | Stream one authorized image |

The health endpoint returns HTTP 200 when PostgreSQL is available and HTTP 503 when the database health query fails.

### Citizen Reports and Geolocation

All report, category and evidence endpoints require a valid JWT access token in the `Authorization`
header. The category catalog and report creation require `reports.create`.

`GET /api/v1/incident-categories` returns active categories, ordered by name and
then ID. A category has an `id`, `name`, and nullable `description`.

```json
[
  {
    "id": "550e8400-e29b-41d4-a716-446655440001",
    "name": "STRONG_CURRENT",
    "description": "Fast-moving water that may sweep away people or vehicles."
  }
]
```

`POST /api/v1/reports` accepts an active category UUID, a description of 10 to
1,000 characters after trimming, and finite JSON numbers for latitude and
longitude. Latitude ranges from -90 to 90 and longitude from -180 to 180. The
body must contain exactly the four documented fields.

```json
{
  "categoryId": "550e8400-e29b-41d4-a716-446655440001",
  "description": "Strong water current covering the street.",
  "latitude": 10.9685,
  "longitude": -74.7813
}
```

The server assigns the authenticated user as owner. A successful request
returns `201 Created` with status `PENDING` and an unassessed severity (`null`).

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440002",
  "categoryId": "550e8400-e29b-41d4-a716-446655440001",
  "description": "Strong water current covering the street.",
  "latitude": 10.9685,
  "longitude": -74.7813,
  "verificationStatus": "PENDING",
  "severity": null,
  "createdAt": "2026-12-16T12:00:00.000Z",
  "updatedAt": "2026-12-16T12:00:00.000Z"
}
```

`GET /api/v1/reports/nearby?latitude=10.9685&longitude=-74.7813&radiusMeters=1000&limit=50`
returns `200 OK` with an array of the same report fields plus `distanceMeters`
for each hit. For example, the report at the query origin has
`"distanceMeters": 0`. An empty search returns `[]`. Results are ordered by
ascending distance and then report ID. The query accepts each parameter once
in decimal notation, with the same coordinate ranges as report creation.

| Query parameter | Required | Bounds and default |
|---|---|---|
| `latitude` | Yes | -90 to 90 |
| `longitude` | Yes | -180 to 180 |
| `radiusMeters` | No | Greater than 0 and at most 10,000, default 1,000 |
| `limit` | No | Integer from 1 to 100, default 50 |

| Report reading permissions | Report visibility |
|---|---|
| `reports.read` and `reports.moderate` | Cross-owner reads, including reports awaiting review |
| `reports.read` or `reports.read_own` without the above combination | Reports owned by the authenticated caller |
| Neither read permission | HTTP 403 |

Private report and evidence responses use `Cache-Control: no-store`. Report responses include exact
coordinates for the authorized scope and omit owner identifiers and account
data. Public map visibility is planned for a later task.

| HTTP status | Condition |
|---|---|
| `400` | Invalid UUID, request body, query, multipart fields or malformed image |
| `401` | Missing, invalid, or expired access token |
| `403` | Missing permission for the requested endpoint |
| `404` | Report or evidence is missing or outside the caller's scope, or the selected category is unavailable |
| `409` | Report is ineligible for editing or has reached its evidence limit |
| `413` | Multipart request, input file or processed file exceeds its size limit |
| `415` | Unsupported multipart or image media type, or image format mismatch |
| `429` | Request rate or concurrent upload limit exceeded |
| `500` | Database operation unavailable, with a generic response |

Swagger describes these contracts at `/api/v1/docs` in development and testing.

### Report Listing and Editing

`GET /api/v1/reports?page=1&limit=20&verificationStatus=PENDING` returns
`items`, `page`, `limit`, `total`, and `totalPages`. `categoryId` (UUID),
`verificationStatus`, and `severity` are optional filters combined with AND.
Severity accepts `LOW`, `MEDIUM`, `HIGH`, or `CRITICAL`. The default page is 1
and the default limit is 20. Both accept integer strings from 1 to 100. Items
are ordered by `createdAt` descending, then `id` descending. The visibility
predicate applies to both the page and the count. Offset pagination is bounded
to 9,900 skipped rows and can shift when reports are inserted or updated
between requests.

`GET /api/v1/reports/:id` validates a UUID and returns the same report fields as
creation. Both a missing report and one outside the caller's scope return the
same `404` response.

`PATCH /api/v1/reports/:id` requires `reports.update_own`, report ownership, and
`PENDING` status. Send one or more of `description`, `categoryId`, `latitude`,
and `longitude`. Send both coordinates together. Description and coordinate
bounds match creation. A different category must be active. The report row is
locked through commit so ownership and verification state stay consistent with
the edit. A readable report owned by someone else still returns `404` on edit.

```json
{
  "description": "The current has reached the nearby houses.",
  "latitude": 10.9686,
  "longitude": -74.7814
}
```

### Private Evidence Uploads

`POST /api/v1/reports/:id/evidences` accepts exactly one `file` field in
`multipart/form-data` and returns `201`. Uploaders need `reports.update_own`,
ownership, and a pending report. JPEG, PNG, and WebP are accepted. The input
and processed file limits are 5 MiB each. The multipart envelope can use up to
64 KiB beyond that. Each report can hold five images. Maximum dimensions are
4,096 pixels per side and 12 million total pixels. The service checks the
signature and decoded format against the declared MIME type, applies image
orientation and re-encodes a single still image. Detected multi-frame images
are rejected. Re-encoding strips metadata including EXIF and GPS.

Upload authorization precedes multipart parsing and is refreshed after image
processing. Disconnection cancels the next processing or persistence step.
An in-flight decoder or filesystem operation retains its upload slot until it
settles. If cancellation occurs during storage or before metadata commit, the
service compensates the file write. An interrupted commit remains subject to
reconciliation.

`GET /api/v1/reports/:id/evidences` returns metadata in ascending creation order
with `id`, `reportId`, `mimeType`, `fileSize` (a decimal byte string), and
`createdAt`. `GET /api/v1/reports/:id/evidences/:evidenceId` streams the
authorized image with the stored `Content-Type`, `nosniff`, and private
`no-store` caching. Ownership scope applies to both routes, and the download
identifier must belong to the requested report. Missing files return `404`.

Set `REPORT_EVIDENCE_STORAGE_ROOT` to an absolute private directory when
overriding the default `uploads/report-evidence` under the backend directory.
On POSIX, use a directory accessible only to the backend account. Keep it and
its parent directories outside static asset directories and writable only by
trusted operators. Place an override outside the repository or under an ignored
directory. Tests always allocate and clean their own OS temporary
directory and ignore the development override at runtime.

| Report operation | Requests per account per minute |
|---|---|
| Create or update | 30 per endpoint |
| Nearby search | 90 |
| Report listing, detail, evidence listing or download | 60 per endpoint |
| Upload evidence | 12, with up to 4 active uploads per application process |

The tighter write and upload limits bound database writes and image processing.
Read limits cap spatial query and streaming work while supporting interactive
use. These limits use the existing Nest throttler with per-process state and
leave the authentication endpoints' existing limits intact. See the
[storage architecture](../docs/architecture/backend-architecture.md#private-evidence-storage)
for reconciliation, operational requirements, and cloud migration.

## Authentication

The authentication system implements:

- Citizen registration.
- Argon2id password hashing.
- Short-lived JWT access tokens.
- Cryptographically secure opaque refresh tokens.
- SHA-256 refresh token hashing.
- Persistent session families.
- Transactional token rotation.
- Refresh token reuse detection.
- Session revocation.
- HttpOnly cookies.
- CSRF protection through a mandatory custom header.
- Authentication rate limiting.

### Register

```http
POST /api/v1/auth/register
Content-Type: application/json
```

Request:

```json
{
  "fullName": "Example Citizen",
  "email": "citizen@example.com",
  "password": "ExamplePassword2026"
}
```

Successful response:

```http
201 Created
```

Registration automatically assigns the CITIZEN role.

Registration does not automatically create an authenticated session.

### Login

```http
POST /api/v1/auth/login
Content-Type: application/json
X-CSRF-Protection: 1
```

Request:

```json
{
  "email": "citizen@example.com",
  "password": "ExamplePassword2026"
}
```

Successful response:

```http
200 OK
Cache-Control: no-store
```

The response body contains:

- Access token.
- Token type.
- Access token expiration.
- Public user information.

The refresh token is delivered separately through an HttpOnly cookie and is never included in the JSON response.

### Refresh

```http
POST /api/v1/auth/refresh
X-CSRF-Protection: 1
```

The client must provide the refresh token cookie.

Successful response:

```http
200 OK
Cache-Control: no-store
```

A successful refresh:

1. Validates the current refresh token.
2. Revokes the previous token.
3. Creates a replacement token.
4. Preserves the original session expiration.
5. Generates a new access token.
6. Updates the refresh token cookie.

Invalid, expired, or reused refresh tokens are rejected with HTTP 401.

Reuse detection revokes the affected session family.

### Logout

```http
POST /api/v1/auth/logout
X-CSRF-Protection: 1
```

Successful response:

```http
204 No Content
Cache-Control: no-store
```

Logout revokes the associated refresh token family and clears the refresh token cookie.

Repeated logout requests are idempotent, subject to rate limiting.

Independent session families remain unaffected.

## Refresh Token Security

Refresh tokens are generated using 64 cryptographically secure random bytes encoded as hexadecimal.

Only SHA-256 token hashes are persisted in PostgreSQL.

Each successful login creates an independent session family.

Refresh token rotation and session revocation use database transactions and pessimistic locking to coordinate concurrent operations.

The original session expiration is preserved during rotation.

Reusing a previously revoked refresh token invalidates the corresponding session family.

## Cookie Security

| Attribute | Configuration |
|---|---|
| Name | refresh_token |
| HttpOnly | true |
| Secure | Enabled in production |
| SameSite | Strict |
| Path | /api/v1/auth |
| Domain | Not explicitly configured |
| Expiration | Absolute session expiration |

The cookie path is derived from the configured API prefix.

Production environments must use HTTPS.

## CSRF Protection

Login, refresh and logout require:

```http
X-CSRF-Protection: 1
```

Requests without the required header or with an invalid value are rejected with HTTP 403.

This custom header is not a cryptographic secret.

Its effectiveness depends on restrictive CORS configuration and browser enforcement.

The initial web deployment should use a same-site frontend and backend architecture.

## Rate Limiting

Login, refresh and logout are protected by rate limiting.

The current limit is five requests per minute per client IP for each endpoint.

Excessive requests return HTTP 429.

The current rate limiter uses in-memory storage.

## Security Considerations and Production Requirements

The following considerations must be addressed before production deployment:

- Configure restrictive CORS policies.
- Enforce HTTPS.
- Configure trusted proxies appropriately.
- Introduce distributed rate limiting when running multiple API instances.
- Implement registration abuse protection.
- Define expired session cleanup and retention policies.
- Preserve revoked token records long enough to support reuse detection.
- Implement security event monitoring and session revocation auditing.
- Prevent sensitive authentication data from appearing in application logs.
- Handle compensating session revocation failures.
- Coordinate refresh requests on the frontend to prevent accidental concurrent token reuse.

Previously issued access tokens remain valid until their expiration after logout.

Immediate JWT invalidation is not implemented in the current authentication flow.

Global authentication and authorization guards protect the current API.
Report access also applies the resource-level ownership and review-state policy.

The session tracking migration must be reviewed before applying it to an existing database containing legacy refresh token records.

## Testing

Run unit tests:

```bash
npm run test
```

Run end-to-end tests:

```bash
npm run test:e2e
```

Generate unit test coverage:

```bash
npm run test -- --coverage
```

Generate E2E test coverage:

```bash
npm run test:e2e -- --coverage
```

Unit tests use mocked dependencies.

End-to-end tests use an isolated PostgreSQL database with PostGIS.

Database migrations must be applied to the testing database before running E2E tests.

### Authentication Test Coverage

Authentication tests cover:

- Citizen registration.
- Password hashing and credential verification.
- JWT generation and validation.
- Environment configuration validation.
- Refresh token generation and hashing.
- Session persistence.
- Transactional token rotation.
- Concurrent refresh requests.
- Refresh token reuse detection.
- Expired and invalid tokens.
- Inactive users.
- Transaction rollback.
- Session isolation.
- Cookie security.
- CSRF protection.
- Logout and session revocation.
- Rate limiting.

### AA-016 Validation Snapshot

| Metric | Result |
|---|---|
| Unit tests | 381 passed |
| E2E tests | 156 passed |
| Automated tests | 537 passed |
| Manual validation | 10 passed |
| Unit test line coverage | 72.43% |
| E2E line coverage | 92.76% |

Unit and E2E coverage are measured independently.

## Code Quality

```bash
npm run format
npx prettier --check "src/**/*.ts" "test/**/*.ts"
npm run lint -- --deny-warnings
npm run build
```

## Continuous Integration

GitHub Actions validates:

- Project structure
- Environment file security
- Code formatting
- Static analysis
- Unit tests
- Database migrations
- End-to-end tests
- Application build
- Docker Compose configuration

## Architecture Principles

- Modular architecture
- SOLID principles
- Separation of concerns
- Dependency injection
- Environment isolation
- Migration-based database management
- Secure configuration
- Defense in depth
- Automated testing
- Continuous integration


## Authentication Guards (AA-017)

The API implements a global authentication guard following
the Secure by Default principle.

All HTTP endpoints require authentication unless explicitly
marked with the `@Public()` decorator.

### Public Endpoints

| Method | Endpoint |
|--------|----------|
| GET | /api/v1 |
| GET | /api/v1/health |
| POST | /api/v1/auth/register |
| POST | /api/v1/auth/login |
| POST | /api/v1/auth/refresh |
| POST | /api/v1/auth/logout |

Public endpoints bypass the access-token guard but remain
subject to their own security requirements, including CSRF
protection, refresh-token validation and rate limiting
where applicable.

### Protected Endpoint

GET /api/v1/auth/me

Required header:

Authorization: Bearer <access_token>

The endpoint returns the authenticated user's identity,
including:

- id
- roleId
- fullName
- email
- isActive

Sensitive properties such as password hashes and refresh
tokens are never included in the authentication context.

### Security Features

- Global authentication through APP_GUARD.
- Explicit public routes through @Public().
- JWT signature and expiration validation.
- Issuer and audience validation.
- Access token type validation.
- Active user verification.
- Rejection of deleted and inactive users.
- Current database-backed user information.
- Authenticated user injection through @CurrentUser().
- HTTP 401 for invalid authentication.
- Cache-Control: no-store for authenticated profiles.

### Security Considerations

- Authentication requires a database lookup for each
  protected request.
- Public routes do not perform optional authentication.
- Existing access tokens may remain valid until expiration
  after logout, provided the user remains active.
- Role-based and permission-based authorization is implemented by the global
  guards. Report operations also validate the caller's resource scope.

### Testing Results

| Metric | Result |
|--------|--------|
| Unit tests | 432 passed |
| E2E tests | 181 passed |
| Total automated tests | 613 passed |
| Unit line coverage | 74.73% |
| E2E line coverage | 93.36% |
| Authentication guard unit coverage | 100% |
| Authentication guard E2E coverage | 100% |
| Lint warnings | 0 |
| Lint errors | 0 |
| Production build | Passed |


## Roles and Permissions Authorization (AA-018)

The API implements Role-Based Access Control (RBAC)
with granular permissions stored in PostgreSQL.

### Authorization Architecture

The security pipeline executes three global guards:

1. AuthenticationGuard
2. RolesGuard
3. PermissionsGuard

Authentication validates the user's identity.
Authorization determines whether the authenticated
user has the privileges required by the endpoint.

### Authorization Components

- AuthorizationService
- AuthorizationContext
- RolesGuard
- PermissionsGuard
- @Roles() decorator
- @Permissions() decorator

### Authorization Rules

- Role requirements use OR logic.
- Permission requirements use AND logic.
- Combined role and permission requirements must
  both be satisfied.
- Empty authorization requirements deny access.
- Administrators cannot bypass explicit restrictions.
- Method-level metadata overrides controller-level metadata.
- Authorization contexts are reused within a single request.
- Roles and permissions are retrieved from PostgreSQL.
- Permissions are not stored inside access tokens.

### Role and Permission Matrix

| Role | Initially Assigned Permissions |
|------|--------------------------------|
| ADMIN | 24 |
| MODERATOR | 14 |
| CITIZEN | 8 |

Total defined permissions: 24.
Total initial role-permission assignments: 46.

### Protected Profile Endpoint

GET /api/v1/auth/me

Requirements:

- Valid access token.
- Active user account.
- users.read_own permission.

### HTTP Security Responses

| Status | Description |
|--------|-------------|
| 200 | Authorized request |
| 401 | Missing or invalid authentication |
| 403 | Insufficient roles or permissions |

### Security Considerations

- Authorization is evaluated using current database
  assignments on each restricted request.
- Authorization contexts are not shared between requests.
- Public routes with authorization requirements deny
  access when no authenticated user is available.
- Ownership permissions require additional resource-level
  ownership validation.
- Test-only authorization controllers are not exposed
  in production.
- Concurrent privilege changes may affect subsequent
  requests rather than operations already in progress.
- Permission revocation testing currently uses an isolated
  database transaction with a redirected repository.
  Additional committed revocation tests are planned
  for AA-020.

### Testing Results

| Metric | Result |
|--------|--------|
| New unit tests | 92 |
| New E2E tests | 42 |
| Total unit tests | 524 passed |
| Total E2E tests | 223 passed |
| Total automated tests | 747 passed |
| Unit statement coverage | 76.40% |
| Unit branch coverage | 67.51% |
| Unit function coverage | 67.30% |
| Unit line coverage | 77.95% |
| E2E statement coverage | 94.10% |
| E2E branch coverage | 76.68% |
| E2E function coverage | 99.13% |
| E2E line coverage | 93.92% |
| AuthorizationService unit line coverage | 100% |
| AuthorizationService E2E line coverage | 93.75% |
| RolesGuard unit and E2E line coverage | 100% |
| PermissionsGuard unit and E2E line coverage | 100% |
| Lint warnings | 0 |
| Lint errors | 0 |
| Production build | Passed |


## Swagger and OpenAPI Documentation (AA-019)

The Arroyo Alert API provides interactive REST API
documentation using Swagger and OpenAPI.

### Technology

- @nestjs/swagger 12.1.3
- OpenAPI 3
- Swagger UI
- NestJS 12
- Zod validation

### Documentation Endpoints

| Endpoint | Description |
|----------|-------------|
| GET /api/v1/docs | Interactive Swagger UI |
| GET /api/v1/docs-json | OpenAPI JSON specification |

### Environment Availability

| Environment | Swagger |
|-------------|---------|
| Development | Enabled |
| Testing | Enabled |
| Production | Disabled |

### Documented API Endpoints

| Method | Endpoint | Security |
|--------|----------|----------|
| GET | /api/v1 | Public |
| GET | /api/v1/health | Public |
| POST | /api/v1/auth/register | Public |
| POST | /api/v1/auth/login | CSRF header |
| POST | /api/v1/auth/refresh | HttpOnly cookie and CSRF |
| POST | /api/v1/auth/logout | CSRF and optional cookie |
| GET | /api/v1/auth/me | Bearer JWT and permission |

### Documentation Architecture

Swagger configuration is isolated from the application
bootstrap logic.

- setup-swagger.ts
- setup-swagger.spec.ts
- Module-specific documentation classes
- Shared HTTP error documentation
- OpenAPI end-to-end tests

Documentation classes implement existing DTO contracts
without replacing Zod runtime validation.

Registration and login schemas explicitly reject
additional properties in their OpenAPI definitions.

### Authentication

Swagger documents two security schemes:

- access-token: JWT Bearer authentication.
- refresh-cookie: HttpOnly refresh token session.

Login, refresh, and logout require the following header:

    x-csrf-protection: 1

The browser manages the HttpOnly session cookie.
Refresh tokens must not be entered manually in Swagger UI.

### Security Considerations

- Swagger is disabled in production.
- Authorization persistence is disabled.
- Raw documentation is restricted to JSON.
- JWT signing secrets are not documented.
- Database credentials are not documented.
- Password hashes are not exposed.
- Refresh token hashes are not exposed.
- Refresh tokens are not included in JSON responses.
- Documentation does not replace runtime security guards.
- Zod and OpenAPI constraints must remain synchronized.
- Production-mode documentation tests use an isolated
  testing database and simulated production configuration.

### Manual Validation

1. Register a test citizen.
2. Authenticate using the login endpoint.
3. Copy the returned access token.
4. Authorize Swagger using the access-token scheme.
5. Retrieve the authenticated user profile.
6. Refresh the session using the CSRF header.
7. Logout using the CSRF header.
8. Verify that subsequent refresh requests return HTTP 401.

Previously issued access tokens may remain valid until
expiration after logout.

### Dependency Security

Removed the unused @nestjs/mau development dependency
and its associated deployment script.

The latest dependency audit reported:

- Production vulnerabilities: 0
- Critical vulnerabilities: 0
- High vulnerabilities: 0
- Moderate vulnerabilities: 0
- Low development vulnerabilities: 2

Remaining development findings are related to minimatch
and @nestjs/cli and will be reviewed during AA-020.

### Testing Results

| Metric | Result |
|--------|--------|
| New unit tests | 23 |
| New E2E tests | 63 |
| Total unit tests | 547 passed |
| Total E2E tests | 286 passed |
| Total automated tests | 833 passed |
| Total test files | 42 |
| Unit statement coverage | 77.95% |
| Unit branch coverage | 68.48% |
| Unit function coverage | 65.45% |
| Unit line coverage | 79.38% |
| E2E statement coverage | 94.48% |
| E2E branch coverage | 76.60% |
| E2E function coverage | 99.17% |
| E2E line coverage | 94.32% |
| Swagger unit coverage | 100% |
| Swagger E2E line coverage | 92.30% |
| Lint warnings | 0 |
| Lint errors | 0 |
| Production build | Passed |


## Security Testing and Sprint Validation (AA-020)

AA-020 completes the Authentication and Security sprint
by strengthening automated security testing, validating
dependency integrity, and verifying the behavior of
authentication, authorization, and session management.

### Dependency Security

Resolved the remaining low-severity dependency findings
associated with minimatch and @nestjs/cli.

The project uses a scoped npm override:

    "overrides": {
      "@nestjs/cli": {
        "minimatch": "11.0.12"
      }
    }

This correction preserves NestJS CLI 12.0.15 without
introducing unnecessary dependency downgrades.

Latest dependency audit:

- Critical vulnerabilities: 0
- High vulnerabilities: 0
- Moderate vulnerabilities: 0
- Low vulnerabilities: 0
- Production vulnerabilities: 0

The override should be removed when NestJS CLI officially
adopts a corrected and compatible minimatch version.

### Authentication Security

Additional HTTP integration tests validate:

- Authorization header enforcement.
- Rejection of tokens supplied through query parameters.
- Rejection of unsupported token transport mechanisms.
- Rejection of unsigned JWTs.
- Rejection of unsupported signing algorithms.
- Rejection of invalid signing secrets.
- Rejection of future-issued tokens.
- Rejection of excessive token lifetimes.
- Rejection of tokens that are not yet active.
- Generic authentication error responses.
- Authentication failure isolation.

### Session Security

Extended refresh token and logout testing includes:

- Independent session families.
- Concurrent rotation of independent sessions.
- Refresh token replay detection.
- Session family revocation.
- Isolation between unrelated users.
- Isolation between sessions of the same user.
- Account deactivation.
- Access token behavior after logout.
- Transaction failure handling.
- Replacement token persistence.
- Pessimistic user locking.

### Authorization Security

Committed database changes are tested without replacing
the authorization service with mocks.

The tests validate:

- Immediate permission revocation on subsequent requests.
- Permission restoration without issuing new access tokens.
- Permission enforcement across users sharing a role.
- Isolation between unrelated roles.
- Multi-permission requirements.
- Combined role and permission requirements.
- Permission enforcement on the authenticated profile endpoint.

E2E test files execute sequentially to prevent concurrent
mutations of shared security data.

Revoked test permissions are restored using finally blocks.

### Swagger Hardening

Improved the OpenAPI documentation by:

- Documenting both HTTP 400 response formats.
- Using oneOf for structured and conventional errors.
- Documenting the HTTP 409 conflict response schema.
- Validating write-only password properties.
- Verifying effective JWT and database configuration secrets.
- Preventing sensitive values from appearing in test assertions.
- Verifying that internal session properties are not exposed.

### Automated Testing

| Testing category | New tests |
|------------------|-----------|
| Authentication security E2E | 20 |
| Session security E2E | 8 |
| Committed permission changes E2E | 6 |
| Swagger hardening E2E | 10 |
| Refresh token transaction unit tests | 31 |
| AuthController session unit tests | 40 |
| AuthService security unit tests | 18 |
| Total new tests | 133 |

### Final Testing Results

| Metric | Result |
|--------|--------|
| Unit test files | 33 |
| E2E test files | 13 |
| Total test files | 46 |
| Unit tests | 636 passed |
| E2E tests | 330 passed |
| Total automated tests | 966 passed |
| Failed tests | 0 |

### Code Coverage

| Metric | Unit | E2E |
|--------|------|-----|
| Statements | 93.58% | 94.48% |
| Branches | 91.51% | 76.60% |
| Functions | 77.27% | 99.17% |
| Lines | 95.46% | 94.32% |

### Critical Component Unit Coverage

| Component | Statements | Branches | Functions | Lines |
|-----------|------------|----------|-----------|-------|
| AuthController | 100% | 100% | 100% | 100% |
| AuthService | 91.30% | 88.88% | 85.71% | 91.30% |
| RefreshTokenService | 100% | 100% | 100% | 100% |
| TokenService | 92.30% | 100% | 80% | 92.30% |
| PasswordService | 100% | 100% | 100% | 100% |
| AuthorizationService | 100% | 100% | 100% | 100% |
| AuthenticationGuard | 100% | 100% | 100% | 100% |
| PermissionsGuard | 100% | 91.66% | 100% | 100% |
| RolesGuard | 100% | 90% | 100% | 100% |
| UsersService | 98.18% | 97.05% | 100% | 98.18% |

### Quality Gate

The following local validations were completed:

- [x] Reproducible dependency installation
- [x] Prettier formatting validation
- [x] Oxlint validation
- [x] Unit testing
- [x] Test database migrations
- [x] End-to-end testing
- [x] Production build
- [x] Full dependency security audit
- [x] Production dependency security audit

### Security Limitations and Future Improvements

- Previously issued access tokens remain valid until
  expiration after logout, provided the account remains
  active and retains the required permissions.
- Permission changes are enforced on subsequent requests,
  not retroactively on requests already in progress.
- Compensating session revocation may fail during
  database outages.
- Unit transaction mocks do not replace real database
  transaction and concurrency testing.
- Production requires HTTPS and appropriate CORS policies.
- Distributed rate limiting and registration abuse
  prevention remain future improvements.
- Refresh token retention and cleanup policies must
  be implemented before production deployment.
- E2E coverage targets of 95% for lines and 80% for
  branches remain improvement goals.
- Concurrent E2E executions against the same testing
  database must be avoided.
- Zero reported dependency vulnerabilities does not
  guarantee the absence of application vulnerabilities.

### Sprint 01 Status

Authentication and authorization foundations have been
implemented and validated locally.

Final sprint completion remains subject to successful
remote CI validation, pull request integration, and
release validation.
