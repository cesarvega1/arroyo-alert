import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateReportsTables1797445383627 implements MigrationInterface {
  name = 'CreateReportsTables1797445383627';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "incident_categories" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(100) NOT NULL,
        "description" text,
        "is_active" boolean NOT NULL DEFAULT true,
        CONSTRAINT "UQ_3cdd4aca5a332d6a0681dd80936" UNIQUE ("name"),
        CONSTRAINT "PK_2cfeab33a7bb30b307dafb8b3b1" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "reports" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "category_id" uuid NOT NULL,
        "description" text NOT NULL,
        "location" geography(Point, 4326) NOT NULL,
        "verification_status" character varying NOT NULL DEFAULT 'PENDING',
        "severity" character varying,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_reports_verification_status"
          CHECK ("verification_status" IN ('PENDING', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED')),
        CONSTRAINT "CK_reports_severity"
          CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
        CONSTRAINT "PK_d9013193989303580053c0b5ef6" PRIMARY KEY ("id"),
        CONSTRAINT "FK_reports_user_id"
          FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_reports_category_id"
          FOREIGN KEY ("category_id") REFERENCES "incident_categories" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "report_evidences" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "report_id" uuid NOT NULL,
        "storage_key" character varying NOT NULL,
        "mime_type" character varying NOT NULL,
        "file_size" bigint NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CK_report_evidences_file_size" CHECK ("file_size" >= 0),
        CONSTRAINT "PK_ecf67205ad1e73c545bf3026816" PRIMARY KEY ("id"),
        CONSTRAINT "FK_report_evidences_report_id"
          FOREIGN KEY ("report_id") REFERENCES "reports" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_reports_user_id" ON "reports" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reports_category_id" ON "reports" ("category_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reports_location" ON "reports" USING GiST ("location")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reports_verification_status" ON "reports" ("verification_status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reports_created_at" ON "reports" ("created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_report_evidences_report_id" ON "report_evidences" ("report_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "report_evidences"`);
    await queryRunner.query(`DROP TABLE "reports"`);
    await queryRunner.query(`DROP TABLE "incident_categories"`);
  }
}
