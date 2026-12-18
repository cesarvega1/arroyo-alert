# ARROYO ALERT — Backend Architecture

## 1. Overview

The ARROYO ALERT backend is built using NestJS and
TypeScript, following a modular monolith architecture.

The architecture promotes separation of concerns,
maintainability, testability, security and scalability.

Business capabilities are organized into independent
NestJS modules within a single backend application.

## 2. Technology Stack

| Technology | Purpose |
|---|---|
| Node.js 24 | JavaScript runtime |
| NestJS 12 | Backend framework |
| TypeScript | Type-safe development |
| TypeORM | Object-relational mapping |
| PostgreSQL 16 | Relational database |
| PostGIS 3.7 | Geospatial data management |
| Zod | Configuration validation |
| Vitest | Automated testing |
| Supertest | HTTP integration testing |
| Oxlint | Static code analysis |
| Prettier | Code formatting |

## 3. Architectural Pattern

The backend follows a modular monolith architecture.

Each business module encapsulates its own responsibilities
and communicates with other modules through defined
service interfaces.

```mermaid
flowchart TD
    CLIENT[Client Application]
    CONTROLLER[Controllers]
    SERVICE[Services]
    REPOSITORY[TypeORM Repositories]
    DATABASE[(PostgreSQL + PostGIS)]

    CLIENT -->|HTTP Request| CONTROLLER
    CONTROLLER --> SERVICE
    SERVICE --> REPOSITORY
    REPOSITORY --> DATABASE
```

## 4. Application Layers

### 4.1 Controllers

Controllers handle incoming HTTP requests, delegate
operations to services and return HTTP responses.

Controllers should not contain business logic or
direct database queries.

### 4.2 Services

Services implement business rules, coordinate
application operations and communicate with repositories
or external services.

### 4.3 Repositories

TypeORM repositories provide access to persistent data.

They are responsible for database operations such as:

- Creating records.
- Finding records.
- Updating records.
- Deleting records.
- Executing database queries.

Custom repositories may be introduced when complex
queries require additional abstraction.

### 4.4 Entities

Entities define the database persistence model.

They represent tables, columns, relationships,
constraints and database indexes.

### 4.5 Data Transfer Objects

DTOs define the structure of data exchanged through
application interfaces.

They should remain independent from persistence entities
and prevent direct exposure of sensitive fields.

## 5. Backend Directory Structure

### Current Foundation

```text
backend/
├── src/
│   ├── config/
│   │   ├── configuration/
│   │   ├── schemas/
│   │   └── validators/
│   ├── database/
│   │   ├── migrations/
│   │   ├── data-source.ts
│   │   └── database.module.ts
│   ├── modules/
│   │   └── health/
│   │       ├── health.controller.ts
│   │       ├── health.controller.spec.ts
│   │       ├── health.service.ts
│   │       ├── health.service.spec.ts
│   │       └── health.module.ts
│   ├── app.controller.ts
│   ├── app.controller.spec.ts
│   ├── app.service.ts
│   ├── app.module.ts
│   └── main.ts
├── test/
├── .env.example
├── .env.test.example
├── package.json
└── README.md
```

### Planned Business Module Structure

Each business module should follow a consistent structure.

```text
modules/
└── reports/
    ├── dto/
    │   ├── create-report.dto.ts
    │   └── update-report.dto.ts
    ├── entities/
    │   └── report.entity.ts
    ├── enums/
    ├── reports.controller.ts
    ├── reports.controller.spec.ts
    ├── reports.service.ts
    ├── reports.service.spec.ts
    └── reports.module.ts
```

Additional directories should only be introduced when
required by the complexity of the module.

## 6. Application Modules

| Module | Responsibility | Status |
|---|---|---|
| Health | Application and database health | Implemented |
| Auth | Registration, authentication, session rotation, and global access guards | Implemented |
| Users | Account persistence, credentials, and authenticated profile lookup | Implemented |
| Roles and permissions | Granular permission catalog, role assignments, and access evaluation | Implemented |
| Reports | Citizen report creation, listing, editing, and nearby search | Implemented |
| Incident Categories | Active category catalog and seed data | Implemented |
| Incidents | Persistence, lifecycle, spatial suggestions and confirmed report links | Implemented (AA-031 through AA-033) |
| Evidence | Private image uploads and authenticated local streaming | Implemented |
| Moderation | Report verification and moderation | Planned |
| Alerts | Community alerts | Planned |
| AI | AI service integration | Planned |
| Audit | Security and activity audit logs | Planned |

`ReportsModule` registers `Report` and `ReportEvidence` with TypeORM.
`IncidentCategoriesModule` serves the active category catalog. The global
authentication and permission guards protect the catalog and report creation.
`ReportAccessPolicy` resolves the caller's permissions through
`AuthorizationService` for listing, detail, nearby search, updates, and
evidence. Either report read permission grants access to owned reports. Reading
across owners requires both `reports.read` and `reports.moderate`. Queries apply
ownership before returning rows or totals. Report updates and uploads require
`reports.update_own`, ownership, and `PENDING` status. Moderators use the same
write rule as citizens. Public map visibility remains deferred.

`IncidentsModule` registers `Incident` through `TypeOrmModule.forFeature`.
Nest loads it through `autoLoadEntities` and the CLI discovers the compiled
entity through the existing `modules/**/*.entity.js` glob. Categories expose
their incidents and incidents expose their reports through inverse relations.
Report creation leaves the optional incident reference unset. These relations
load only on request.

`IncidentsModule` imports `AuthModule` and exports `IncidentsService`.
The caller comes from the authenticated server context. Each write retrieves
effective permissions through `AuthorizationService` using the caller's role ID
before opening a transaction. The service ignores permission claims in the
caller and rejects extra payload fields. The existing `incidents.read` grant
alone authorizes no writes.

Creation requires `incidents.create`. Edits and activation require
`incidents.update`. Resolution and closure require `incidents.resolve`.
One transition table pairs each target state with its only valid predecessor
and required permission. Invalid transitions and edits after resolution raise
a conflict. Unexpected errors retain their cause internally and return a
generic server error.

The service maps validated fields explicitly and returns a response without
relations. The [backend README](../../backend/README.md#incident-management-service-aa-032)
lists the input limits.

`IncidentGroupingService` handles read-only suggestions and explicit
association separately. It resolves current database permissions before
looking up resources. Report suggestions require report read and moderation
plus incident read. Association requires report read and moderation plus
incident update. Duplicate searches require incident read plus create or
update. Only the authenticated server context supplies the role ID.

The association operation requires a human decision expressed by the literal
boolean `confirmed: true`. No candidate list grants authority to write. Invalid
input produces 400, denied access 403, missing resources 404 and incompatible
states, links, categories or distances 409. Unexpected failures produce a
generic 500 with the cause retained internally. HTTP routes, automatic
grouping, moderation, reassignment and full audit history remain deferred.

Authentication resolves the active user for each protected request. Report
permissions are evaluated against the database at request time. Evidence upload
checks them before parsing and again after image processing. Writes lock the
report to protect ownership and `PENDING` state through the mutation.
Permission changes after the final permission lookup apply to subsequent
checks and requests. They do not roll back an authorized transaction that has
already reached commit.

### Private Evidence Storage

`ReportEvidenceService` uses the injected `EvidenceStorage` interface for
exclusive storage, authorized stream access, and removal. `LocalEvidenceStorage`
uses UUID-only keys, private directory and file permissions on POSIX, exclusive
file creation, and canonical path checks. Read operations reject symlinks,
hard links, non-regular files and entries replaced between lookup and open.
The upload parser uses Nest's Express multipart interceptor with file, field,
and part limits. The upload interceptor counts request bytes, including chunked
requests, and owns the concurrency slot until the parser, request body, and
any started processing settle. Image
handling uses sharp 0.35.6 with libvips, bounded decoding, orientation, and
metadata-stripping re-encoding. [Nest multipart upload](https://docs.nestjs.com/techniques/file-upload) · [sharp image output](https://sharp.pixelplumbing.com/api-output/#tobuffer)

The endpoint checks authorization before parsing. The service validates and
stores processed bytes before locking the report row. It then rechecks report
ownership and status, counts existing images under the same lock, and records
metadata. Database rollback before commit triggers file cleanup. A failed
cleanup or an uncertain commit logs a generic reconciliation event. A process
crash can leave an unreferenced file. Reconciliation should compare persisted
keys with storage after a grace period and quarantine unreferenced files before
removal. Operators should also track missing files and back up metadata and
objects together.

An interrupted request cannot move from parsing into image processing or from
completed processing into persistence. An already running native decode must
settle and retains its slot. Cancellation during a file write is compensated
once the write settles. Cancellation observed before the database callback
returns rolls back metadata. Once commit starts, the existing reconciliation
rules apply. Graceful application shutdown rejects new uploads and drains active
work before test storage is removed. [Node.js HTTP lifecycle](https://nodejs.org/api/http.html#class-httpincomingmessage)

Production deployment still needs isolated image processing, malware scanning,
storage quotas and backups, distributed throttling, and trustworthy proxy and
request timeout configuration. File validation and re-encoding address format,
size, and metadata. Malware scanning provides a separate control.

A future object storage provider can implement the same DI contract using
conditional writes and private objects. Copy and verify existing files under
their UUID keys before switching providers, preserve MIME and size metadata,
and keep download authorization at the API boundary throughout the migration.

## 7. Dependency Injection

NestJS dependency injection is used to manage
dependencies between application components.

```mermaid
flowchart LR
    MODULE[NestJS Module]
    CONTROLLER[Controller]
    SERVICE[Service]
    REPOSITORY[Repository]

    MODULE -->|Registers| CONTROLLER
    MODULE -->|Registers| SERVICE
    CONTROLLER -->|Injects| SERVICE
    SERVICE -->|Injects| REPOSITORY
```

Dependencies should be injected through constructors.

This approach improves testability and reduces
coupling between application components.

## 8. Database Architecture

The backend uses TypeORM to communicate with PostgreSQL.

PostGIS provides geographic data types, spatial indexes
and location-based queries.

Database configuration is centralized through
NestJS ConfigModule and validated using Zod.

Database management rules:

- Automatic synchronization is disabled.
- Automatic schema deletion is disabled.
- Schema changes require versioned migrations.
- Development and testing databases are isolated.
- Database credentials must not be committed.
- UUIDs will be used for business entity identifiers.
- Report locations use GeoJSON points backed by PostGIS `geography(Point, 4326)`.
- Date and time values will be managed in UTC.

## 9. API Design

The backend exposes a versioned REST API.

Base path:

`/api/v1`

### Implemented Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | /api/v1 | API information |
| GET | /api/v1/health | Application and database health |
| POST | /api/v1/auth/register | Register a citizen |
| POST | /api/v1/auth/login | Start an authenticated session |
| POST | /api/v1/auth/refresh | Rotate the refresh token and issue a new access token |
| POST | /api/v1/auth/logout | Clear the cookie and revoke its session when present |
| GET | /api/v1/auth/me | Retrieve the authenticated profile |
| GET | /api/v1/incident-categories | List active incident categories |
| POST | /api/v1/reports | Create an owned report with a location |
| GET | /api/v1/reports | List and filter readable reports |
| GET | /api/v1/reports/nearby | Find reports by distance within the caller's scope |
| GET | /api/v1/reports/:id | Retrieve a readable report |
| PATCH | /api/v1/reports/:id | Update an owned pending report |
| POST | /api/v1/reports/:id/evidences | Attach a private image |
| GET | /api/v1/reports/:id/evidences | List evidence metadata |
| GET | /api/v1/reports/:id/evidences/:evidenceId | Stream authorized evidence |

### HTTP Status Codes

| Code | Description |
|---|---|
| 200 | Successful request |
| 201 | Resource created |
| 204 | Successful request without response body |
| 400 | Invalid request |
| 401 | Authentication required |
| 403 | Insufficient permissions |
| 404 | Resource not found |
| 409 | Resource conflict |
| 413 | Payload exceeds an upload limit |
| 415 | Unsupported media type |
| 429 | Request rate or concurrency limit exceeded |
| 500 | Internal server error |
| 503 | Service unavailable |

Swagger documents the API in development and testing. See the
[backend endpoint contracts](../../backend/README.md#citizen-reports-and-geolocation)
for request examples, permissions, and error responses.

## 10. Request Lifecycle

The following diagram represents the planned NestJS
request processing architecture.

```mermaid
flowchart TD
    REQUEST[HTTP Request]
    MIDDLEWARE[Middleware]
    GUARD[Guards]
    INTERCEPTOR[Interceptors - Before]
    PIPE[Pipes]
    CONTROLLER[Controller]
    SERVICE[Service]
    REPOSITORY[Repository]
    INTERCEPTOR_OUT[Interceptors - After]
    RESPONSE[HTTP Response]
    FILTER[Exception Filters]

    REQUEST --> MIDDLEWARE
    MIDDLEWARE --> GUARD
    GUARD --> INTERCEPTOR
    INTERCEPTOR --> PIPE
    PIPE --> CONTROLLER
    CONTROLLER --> SERVICE
    SERVICE --> REPOSITORY
    REPOSITORY --> SERVICE
    SERVICE --> INTERCEPTOR_OUT
    INTERCEPTOR_OUT --> RESPONSE
    GUARD -.->|Unhandled exception| FILTER
    PIPE -.->|Unhandled exception| FILTER
    SERVICE -.->|Unhandled exception| FILTER
    FILTER --> RESPONSE
```

Middleware, guards, pipes, interceptors and custom
exception filters will be introduced as required.

## 11. Security Architecture

The planned security architecture includes:

- JWT-based authentication.
- Access and refresh tokens.
- Role-based access control.
- Permission-based authorization.
- Secure password hashing.
- Request validation.
- Rate limiting.
- CORS configuration.
- Audit logging.
- Environment variable protection.
- Sensitive data filtering.

Security must be considered throughout the
development lifecycle.

## 12. Health Monitoring

The implemented health endpoint verifies PostgreSQL
availability using a lightweight SQL query.

`GET /api/v1/health`

The endpoint returns HTTP 200 when the database
health query succeeds and HTTP 503 when it fails.

This endpoint represents application readiness and
database availability, not comprehensive system monitoring.

## 13. Testing Architecture

The backend follows an automated testing strategy
using Vitest and Supertest.

### Unit Tests

Unit tests verify individual components using
isolated and mocked dependencies.

### End-to-End Tests

End-to-end tests verify HTTP behavior and integration
with a dedicated PostgreSQL testing database.

### Continuous Integration

GitHub Actions validates:

- Code formatting.
- Static analysis.
- Unit tests.
- Database migrations.
- End-to-end tests.
- Application compilation.

At the completion of task AA-007, the backend
contained 51 passing unit tests and 7 passing
end-to-end tests.

## 14. Artificial Intelligence Integration

The backend will communicate with an independent
Python FastAPI service.

The AI service will assist with report analysis and
classification without becoming the authoritative
source of emergency decisions.

The backend remains responsible for business rules,
authorization and persistence.

AI-assisted recommendations require appropriate
validation and human oversight.

## 15. Architectural Rules

- Controllers must not contain business logic.
- Services must have clearly defined responsibilities.
- Modules must minimize coupling.
- Dependencies must use dependency injection.
- DTOs and entities must remain independent.
- Database changes must use migrations.
- Tests must not connect to development databases.
- Sensitive information must not appear in logs.
- New business functionality must include tests.
- All changes must pass continuous integration.
- Code and technical documentation must use English.

## 16. Architecture Evolution

The modular monolith is the initial architecture
for the ARROYO ALERT MVP.

Future architectural changes must be justified by
measurable requirements, operational constraints
or significant changes in system complexity.

Microservices should not be introduced without
a clear technical or business justification.

Architecture decisions must be documented using
Architecture Decision Records (ADRs).
