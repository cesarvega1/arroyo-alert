# ARROYO ALERT — Database Design

## 1. Overview

ARROYO ALERT uses PostgreSQL as its primary relational
database and PostGIS for geospatial data management.

The database architecture is designed to support:

- User management and authentication.
- Role-based access control.
- Geolocated citizen reports.
- Incident management.
- Evidence storage references.
- AI-assisted report analysis.
- Report moderation.
- Community alerts.
- Activity and security audit logs.

This document describes the MVP database model. The security tables,
incidents, incident categories, citizen reports, and report evidence metadata are
implemented through versioned TypeORM migrations.

## 2. Database Technologies

| Technology | Purpose |
|---|---|
| PostgreSQL 16 | Relational database management |
| PostGIS 3.7 | Geospatial data management |
| TypeORM | Object-relational mapping |
| Docker Compose | Local database infrastructure |
| Zod | Database configuration validation |
| DBeaver | Database administration |

## 3. Database Design Principles

- Relational database normalization.
- UUID identifiers for business entities.
- Referential integrity through foreign keys.
- Explicit database constraints.
- Consistent snake_case naming conventions.
- UTC timestamp management.
- Secure credential storage.
- Geospatial indexing.
- Migration-based schema management.
- Separation of development and testing environments.
- Data minimization and privacy protection.

## 4. Database Environments

| Environment | Database | Port | User |
|---|---|---|---|
| Development | arroyo_alert | 5434 | arroyo |
| Testing | arroyo_alert_test | 5435 | arroyo_test |

Both environments run independently using Docker.

Testing database isolation is enforced through
environment validation and database identity checks.

Production infrastructure will be defined separately.

## 5. Entity Relationship Diagram

The diagram shows the full MVP model, including planned tables.

```mermaid
erDiagram

    ROLES ||--o{ USERS : assigned_to
    ROLES ||--o{ ROLE_PERMISSIONS : contains
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : grants
    USERS ||--o{ REFRESH_TOKENS : owns

    USERS ||--o{ REPORTS : creates
    INCIDENT_CATEGORIES ||--o{ REPORTS : categorizes
    INCIDENT_CATEGORIES ||--o{ INCIDENTS : categorizes

    INCIDENTS o|--o{ REPORTS : groups
    REPORTS ||--o{ REPORT_EVIDENCES : contains
    REPORTS ||--o{ AI_ANALYSES : analyzed_by

    REPORTS ||--o{ MODERATIONS : reviewed_through
    USERS ||--o{ MODERATIONS : performs

    INCIDENTS ||--o{ ALERTS : generates
    USERS ||--o{ ALERTS : publishes
    USERS o|--o{ AUDIT_LOGS : generates

    ROLES {
        uuid id PK
        varchar name UK
        text description
    }

    PERMISSIONS {
        uuid id PK
        varchar name UK
        text description
    }

    ROLE_PERMISSIONS {
        uuid role_id PK, FK
        uuid permission_id PK, FK
    }

    USERS {
        uuid id PK
        uuid role_id FK
        varchar full_name
        varchar email UK
        varchar password_hash
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        varchar token_hash
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    INCIDENT_CATEGORIES {
        uuid id PK
        varchar name UK
        text description
        boolean is_active
    }

    REPORTS {
        uuid id PK
        uuid user_id FK
        uuid category_id FK
        uuid incident_id FK
        text description
        geography location
        varchar verification_status
        varchar severity
        timestamptz created_at
        timestamptz updated_at
    }

    REPORT_EVIDENCES {
        uuid id PK
        uuid report_id FK
        varchar storage_key
        varchar mime_type
        bigint file_size
        timestamptz created_at
    }

    INCIDENTS {
        uuid id PK
        uuid category_id FK
        varchar title
        text description
        geography location
        varchar severity
        varchar status
        timestamptz created_at
        timestamptz updated_at
        timestamptz resolved_at
    }

    AI_ANALYSES {
        uuid id PK
        uuid report_id FK
        varchar provider
        varchar model
        varchar predicted_category
        varchar predicted_severity
        numeric confidence
        jsonb result
        timestamptz created_at
    }

    MODERATIONS {
        uuid id PK
        uuid report_id FK
        uuid moderator_id FK
        varchar decision
        text reason
        timestamptz created_at
    }

    ALERTS {
        uuid id PK
        uuid incident_id FK
        uuid created_by FK
        varchar title
        text message
        varchar severity
        varchar status
        timestamptz published_at
        timestamptz expires_at
        timestamptz created_at
    }

    AUDIT_LOGS {
        uuid id PK
        uuid user_id FK
        varchar action
        varchar entity_type
        uuid entity_id
        jsonb metadata
        timestamptz created_at
    }
```

## 6. Database Tables

### 6.1 roles

Defines the available application roles.

Initial proposed roles:

- ADMIN
- MODERATOR
- CITIZEN

Each user belongs to one role in the initial MVP.

### 6.2 permissions

Stores granular application permissions.

Examples:

- users.read
- users.manage
- reports.create
- reports.read
- reports.moderate
- incidents.manage
- alerts.publish
- audit.read

The final permission catalog will be defined during
authentication and authorization implementation.

### 6.3 role_permissions

Associates roles with permissions through a
many-to-many relationship.

The combination of role_id and permission_id
forms a composite primary key.

This prevents duplicate permission assignments.

### 6.4 users

Stores registered application users.

Responsibilities:

- User identification.
- Authentication credentials.
- Role assignment.
- Account activation.
- Account timestamps.

User emails must be unique and normalized.

Passwords must never be stored in plain text.

### 6.5 refresh_tokens

Stores refresh token references and their lifecycle.

Responsibilities:

- Session renewal.
- Token expiration.
- Token revocation.
- Session security.

Only secure token hashes must be stored.

A user may have multiple refresh tokens associated
with different sessions.

### 6.6 incident_categories

Stores configurable categories of reports
and incidents.

Initial categories:

- STRONG_CURRENT
- FLOODING
- WATER_ACCUMULATION
- VEHICLE_AFFECTED
- DRAINAGE_BLOCKAGE
- OTHER

Categories have a generated UUID, a unique `varchar(100)` name, an optional
description, and a required `is_active` flag that defaults to `true`. The seed
inserts missing names in a transaction and keeps existing UUIDs, descriptions,
and activation settings. Deactivate a category to retain its report history.

### 6.7 reports

Stores citizen-generated reports.

A report contains:

- Reporting user.
- Incident category.
- Description.
- Geographic location.
- Verification status.
- Severity level.
- Creation and update timestamps.

Verification is required and defaults to `PENDING`. Severity is nullable without
a default. `NULL` represents an unassessed report. Independent `CHECK`
constraints enforce the allowed values for each field. The creation and update
timestamps use `timestamptz`.

Report creation checks the active category and saves the report in one
`READ COMMITTED` transaction. PostgreSQL holds a `FOR SHARE` lock on the
category until the transaction ends. A deactivation that holds the row lock
first is observed by the active category check. If report creation acquires the
lock first, the deactivation waits and the report retains its category history.
[PostgreSQL row-level locks](https://www.postgresql.org/docs/16/explicit-locking.html#LOCKING-ROWS)

Editing and evidence creation acquire a `FOR UPDATE` lock on the report and
check its owner and `PENDING` state inside the transaction. Editing locks the
report before taking a shared lock on a replacement active category. Report
creation only locks the category. Listing combines authorized ownership and
filter predicates with offset pagination and orders by `created_at DESC, id
DESC`. One `REPEATABLE READ` snapshot covers both page and count queries. The
existing category, owner, verification, and creation indexes support this API.
Severity filtering can require a scan of the other qualifying rows. The page
cap bounds skip work, and separate API requests can observe different snapshots.

`incident_id` is a nullable UUID. Existing and new reports start unassigned.
`FK_reports_incident_id` restricts deletion of an incident while reports refer to it.

### 6.8 report_evidences

Stores references to evidence associated with reports.

Supported evidence may include:

- Photographs.
- Additional supported media types.

Each evidence record requires a report, a storage key, a MIME type, a
non-negative `bigint` file size in bytes, and a `timestamptz` creation timestamp.
TypeORM returns the file size as a decimal string to preserve 64-bit precision.
Each UUID storage key refers to one re-encoded private image. The five-file
ceiling is enforced by counting evidence under the locked parent report in the
same transaction as insertion. The Postgres and filesystem writes have
separate lifecycles and use compensating file cleanup and operational
reconciliation. See [Private Evidence Storage](backend-architecture.md#private-evidence-storage).

Cancellation after the file write but before the transaction callback returns
rolls back metadata and triggers file cleanup. If commit has already started,
a follow-up read may confirm the inserted record. An unknown commit outcome
retains the file for later reconciliation to avoid deleting committed evidence.

### 6.9 incidents

Each incident has a generated UUID, a required category, a title, a description
and a point location. It can group zero or more reports. `FK_incidents_category_id`
restricts deletion of referenced categories.

`CK_incidents_severity` requires an explicit LOW, MEDIUM, HIGH or CRITICAL value
together with the column's NOT NULL constraint. `CK_incidents_status` allows
OPEN (default), ACTIVE, RESOLVED and CLOSED. Both use varchar columns.
Creation and update timestamps default to the current time. TypeORM maintains
`updated_at` on updates. The nullable `resolved_at` starts unset.

Multiple reports may describe the same real-world
flooding event.

Grouping reports into incidents helps reduce
duplicate information and improves monitoring.

An incident maintains its own lifecycle and severity,
independent of individual report verification.

AA-032 uses READ COMMITTED transactions. Creation and category changes take
a shared row lock on the active category so it cannot be deactivated during
the write. Edits and transitions first lock the incident with FOR UPDATE.
A competing writer waits and then checks the latest committed state.

The service permits OPEN to ACTIVE, ACTIVE to RESOLVED and RESOLVED to CLOSED.
Only the first two states allow information edits. Resolution writes status
and the server-generated resolution time in one update. Closure changes status
and leaves the original resolution time intact. The database CHECK limits
the status vocabulary. The service enforces transition order. No operation
deletes incidents or changes existing reports and evidence.

### 6.10 ai_analyses

Stores AI-assisted analysis results.

Responsibilities:

- Suggested incident classification.
- Suggested severity.
- Confidence information when available.
- Provider and model identification.
- Structured analysis results.

Multiple analyses may be associated with a report.

AI-generated classifications are advisory and
must not automatically verify reports, publish alerts
or replace human moderation.

Confidence values must not be interpreted as
guarantees of accuracy or safety.

### 6.11 moderations

Stores moderation decisions and review history.

Each moderation record identifies:

- The reviewed report.
- The moderator responsible.
- The moderation decision.
- The reason for the decision.
- The decision timestamp.

Moderation history must be preserved for
accountability and traceability.

### 6.12 alerts

Stores community alerts associated with incidents.

An alert contains:

- Related incident.
- Responsible publisher.
- Title and message.
- Severity.
- Publication status.
- Publication and expiration timestamps.

Alerts require appropriate authorization.

Community alerts do not replace official
emergency warnings.

### 6.13 audit_logs

Records security-related and relevant business events.

Examples:

- Authentication events.
- Role modifications.
- Permission modifications.
- Report moderation.
- Incident status changes.
- Alert publication.

The user_id field may be null for system-generated
events or events without an identified user.

Audit metadata must not include passwords, tokens
or unnecessary sensitive personal information.

## 7. Enumerations

Report verification and severity are implemented. The other enumerations will
be confirmed as their modules are implemented.

### Report Verification Status

| Value | Description |
|---|---|
| PENDING | Waiting for review |
| UNDER_REVIEW | Currently being reviewed |
| VERIFIED | Accepted by moderation |
| REJECTED | Rejected by moderation |

### Incident Status

| Value | Description |
|---|---|
| OPEN | Incident has been registered |
| ACTIVE | Incident is currently active |
| RESOLVED | Incident has been resolved |
| CLOSED | Incident lifecycle has ended |

### Severity

| Value | Description |
|---|---|
| LOW | Low estimated severity |
| MEDIUM | Moderate estimated severity |
| HIGH | High estimated severity |
| CRITICAL | Critical estimated severity |

### Alert Status

| Value | Description |
|---|---|
| DRAFT | Alert has not been published |
| PUBLISHED | Alert has been published |
| EXPIRED | Alert validity period has ended |
| CANCELLED | Alert has been cancelled |

### Moderation Decision

| Value | Description |
|---|---|
| APPROVED | Report accepted |
| REJECTED | Report rejected |
| REQUEST_CHANGES | Additional information required |

Report verification, incident status and severity
represent independent concepts.

## 8. Database Relationships

| Parent | Child | Relationship |
|---|---|---|
| roles | users | One-to-many |
| roles | permissions | Many-to-many |
| users | refresh_tokens | One-to-many |
| users | reports | One-to-many |
| incident_categories | reports | One-to-many |
| incident_categories | incidents | One-to-many |
| incidents | reports | One-to-many, optional for reports |
| reports | report_evidences | One-to-many |
| reports | ai_analyses | One-to-many |
| reports | moderations | One-to-many |
| users | moderations | One-to-many |
| incidents | alerts | One-to-many |
| users | alerts | One-to-many |
| users | audit_logs | One-to-many, optional actor |

Foreign key deletion behavior must be defined
explicitly in database migrations.

The `reports.user_id` and `reports.category_id` foreign keys use `ON DELETE
RESTRICT` to preserve report history. The `report_evidences.report_id` foreign
key uses `ON DELETE CASCADE` so an explicit report deletion removes its evidence
metadata. That cascade affects database rows only.

## 9. Geospatial Data Management

PostGIS enables geographic data storage and
location-based queries.

Report and incident locations use `geography(Point, 4326)`.

SRID 4326 represents WGS 84. TypeORM maps both locations to GeoJSON `Point`
values with `[longitude, latitude]` coordinate order.

Example:

```sql
SELECT ST_SetSRID(
    ST_MakePoint(-74.7813, 10.9685),
    4326
)::geography;
```

This example represents an illustrative geographic
point in Barranquilla.

Report creation validates finite numeric coordinates before persistence.

Valid longitude range:

- -180 to 180 degrees.

Valid latitude range:

- -90 to 90 degrees.

## 10. Spatial Queries

Nearby search binds longitude, latitude, radius, limit, and the owner UUID when
scoped to a single owner. The origin is a WGS 84 point cast to `geography`.
`ST_DWithin` filters on the indexed geography column and `ST_Distance` computes
geodesic distances in meters. Distance and report UUID determine the result
order. PostgreSQL applies the owner predicate before sorting and limiting the
result set. [PostGIS ST_DWithin documentation](https://postgis.net/docs/ST_DWithin.html)

Representative SQL for an owner-scoped radius search follows.

```sql
SELECT report.id, ST_Distance(report.location, origin.location) AS distance_meters
FROM reports AS report
CROSS JOIN (
  SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography AS location
) AS origin
WHERE ST_DWithin(report.location, origin.location, $3)
  AND report.user_id = $5::uuid
ORDER BY distance_meters, report.id
LIMIT $4;
```

### Execution plan evidence

`EXPLAIN (ANALYZE, BUFFERS)` on PostgreSQL 16 and PostGIS 3.7.0 used a sequential
scan on the empty migrated test table for both query scopes. With the same
application SQL and a temporary table containing 25,030 synthetic rows, the
planner selected the `IDX_reports_location` GiST index for both scopes. The
index applied a bounding-box condition, followed by the exact `ST_DWithin`
test. The staff query returned 30 rows. The owner-scoped query returned 15 and
removed 15 through the owner filter before distance sorting. Sequential, index,
and bitmap scans were enabled throughout. The validation transaction rolled
back the temporary table and fixtures.

Planner choices depend on table size, spatial distribution, and radius
selectivity. With dense matches, the query still computes and sorts exact
distances for qualifying rows before applying the result limit.

Geographic proximity alone does not establish
that two reports describe the same incident.

### Incident suggestions and association integrity (AA-033)

The parameterized candidate query builds a WGS 84 origin with
`ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography`.
For report searches, `ST_X` and `ST_Y` extract the stored coordinates.
`ST_DWithin` filters the indexed incident geography in meters and allows
PostgreSQL to use `IDX_incidents_location` (GiST). `ST_Distance` ranks
matching OPEN and ACTIVE incidents of the same category, with ascending UUID
as the tie-breaker. The database applies the result limit after ordering.

Confirmation runs at READ COMMITTED. The transaction locks the incident
first and then the report with FOR UPDATE. It checks the current state,
VERIFIED status and category, then calls `ST_DWithin` on both stored points
with a server limit of 2,000 meters. Only an unassigned report receives
a new `incident_id` and a server-managed update timestamp. Repeating the
same eligible association leaves timestamps untouched.

Incident edits hold the same incident lock while checking linked reports
through `reports.incident_id`. Actual changes to category or point are blocked
when links exist. An unchanged point is compared against stored coordinates
without GeoJSON rounding. Citizen edits require PENDING, so they cannot
move a VERIFIED report. Future verification corrections and reassignment
must preserve this invariant and lock order.

## 11. Database Indexing

The initial indexing strategy includes:

| Table | Column | Index Type |
|---|---|---|
| users | email | Unique |
| roles | name | Unique |
| permissions | name | Unique |
| incident_categories | name | Unique |
| refresh_tokens | token_hash | Unique |
| reports | location | GiST |
| reports | user_id | B-tree |
| reports | category_id | B-tree |
| reports | incident_id | B-tree |
| reports | verification_status | B-tree |
| reports | created_at | B-tree |
| incidents | category_id | B-tree |
| incidents | location | GiST |
| incidents | status | B-tree |
| incidents | created_at | B-tree |
| report_evidences | report_id | B-tree |
| ai_analyses | report_id | B-tree |
| moderations | report_id | B-tree |
| alerts | incident_id | B-tree |
| audit_logs | created_at | B-tree |

Example of a spatial index:

```sql
CREATE INDEX "IDX_reports_location"
ON reports
USING GIST (location);
```

Additional indexes will be introduced based on
actual query patterns and performance measurements.

## 12. Data Integrity

Database constraints will include:

- Primary keys.
- Foreign keys.
- Unique constraints.
- NOT NULL constraints.
- CHECK constraints.
- Composite primary keys.

Business rules must be enforced through an
appropriate combination of database constraints
and application services.

Database transactions will be used when multiple
operations must succeed or fail together.

## 13. Database Normalization

The proposed relational model aims to follow
the first three normal forms where practical.

### First Normal Form (1NF)

- Each record has a unique identifier.
- Relational attributes contain atomic values.
- Repeating relational groups are separated.

### Second Normal Form (2NF)

- Non-key attributes depend on the complete
  primary key.

### Third Normal Form (3NF)

- Non-key attributes should not depend
  transitively on other non-key attributes.

JSONB may be used for flexible AI analysis
results and audit metadata.

Core relational business data must remain
structured and queryable.

## 14. Database Security

- Passwords must be securely hashed.
- Refresh tokens must be stored as secure hashes.
- Database credentials must not be committed.
- Development and testing databases must remain isolated.
- Database access must follow least privilege.
- SQL queries must be parameterized.
- Sensitive information must not be exposed in responses.
- Production database access must be restricted.
- Citizen location data requires appropriate privacy controls.
- Evidence files require access and retention policies.

## 15. Migration Strategy

Database schema changes are managed through TypeORM.

The following options are disabled:

- synchronize
- dropSchema
- migrationsRun

The initial implemented migration is:

`1795890080624-EnablePostGIS.ts`

This migration ensures that the PostGIS extension is available.

`1797445383627-CreateReportsTables.ts` creates `incident_categories`, `reports`,
and `report_evidences` with their indexes and constraints. It uses the existing
PostGIS and `uuid-ossp` extensions. Its down migration drops those three tables
in dependency order and preserves the earlier schema and extensions. Reverting
the migration discards the rows in those tables, so rollback validation uses
the isolated testing database before seeding it.

`1797552000000-CreateIncidents.ts` adds `incidents` and the nullable report
reference without a backfill. Rollback drops the reference (including its
index and constraint) before dropping incidents. This discards incident data
and assignments but preserves the earlier tables and their rows.

Executed migrations are tracked through:

`typeorm_migrations`

Migration commands:

```bash
npm run migration:create -- src/database/migrations/MigrationName

npm run migration:show

npm run migration:run

npm run migration:show:test

npm run migration:run:test
```

Migrations must be reviewed and tested before
being applied to development or production.

Previously deployed migrations must not be
modified retroactively.

## 16. Backup and Recovery

The future production environment must include:

- Automated database backups.
- Defined backup retention policies.
- Secure backup storage.
- Database restoration procedures.
- Periodic recovery testing.

Local Docker volumes provide persistence but
must not be considered a complete backup strategy.

## 17. Implementation Roadmap

### Implemented

- PostgreSQL infrastructure.
- PostGIS extension.
- Development database.
- Testing database.
- TypeORM integration.
- Environment validation.
- Migration system.
- Initial PostGIS migration.
- Security entities and refresh token persistence.
- Incident category catalog and seed.
- Citizen report and evidence metadata entities with geographic indexing.
- Scoped report listing, pending owner edits, and private evidence uploads.
- Incident entities and the optional report-to-incident relationship.
- Database health check.
- Database integration testing.

### Planned

- Public map visibility.
- Cloud evidence storage and production scanning.
- AI analysis persistence.
- Moderation history.
- Community alert persistence.
- Audit logging.
- Production backup and recovery procedures.

## 18. Architecture Evolution

Database changes must be driven by validated
business requirements.

The schema may evolve as ARROYO ALERT progresses
through the MVP implementation.

Significant database architecture decisions must
be documented through Architecture Decision Records.
