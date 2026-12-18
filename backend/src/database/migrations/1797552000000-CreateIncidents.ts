import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIncidents1797552000000 implements MigrationInterface {
  name = 'CreateIncidents1797552000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "incidents" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4() PRIMARY KEY,
        "category_id" uuid NOT NULL,
        "title" character varying NOT NULL,
        "description" text NOT NULL,
        "location" geography(Point, 4326) NOT NULL,
        "severity" character varying NOT NULL,
        "status" character varying NOT NULL DEFAULT 'OPEN',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "resolved_at" timestamptz,
        CONSTRAINT "CK_incidents_severity"
          CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
        CONSTRAINT "CK_incidents_status"
          CHECK ("status" IN ('OPEN', 'ACTIVE', 'RESOLVED', 'CLOSED')),
        CONSTRAINT "FK_incidents_category_id"
          FOREIGN KEY ("category_id") REFERENCES "incident_categories" ("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "reports"
        ADD COLUMN "incident_id" uuid,
        ADD CONSTRAINT "FK_reports_incident_id"
          FOREIGN KEY ("incident_id") REFERENCES "incidents" ("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_incidents_category_id" ON "incidents" ("category_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_incidents_status" ON "incidents" ("status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_incidents_created_at" ON "incidents" ("created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_incidents_location" ON "incidents" USING GiST ("location")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reports_incident_id" ON "reports" ("incident_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "reports" DROP COLUMN "incident_id"`);
    await queryRunner.query(`DROP TABLE "incidents"`);
  }
}
