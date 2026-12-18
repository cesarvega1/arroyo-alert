import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Point, Relation } from 'typeorm';

import { IncidentCategory } from '../../incident-categories/entities/incident-category.entity.js';
import { Incident } from '../../incidents/entities/incident.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { ReportSeverity } from '../enums/report-severity.enum.js';
import { ReportVerificationStatus } from '../enums/report-verification-status.enum.js';
import { ReportEvidence } from './report-evidence.entity.js';

@Entity('reports')
@Check(
  'CK_reports_verification_status',
  `"verification_status" IN (${Object.values(ReportVerificationStatus)
    .map((status) => `'${status}'`)
    .join(', ')})`,
)
@Check(
  'CK_reports_severity',
  `"severity" IN (${Object.values(ReportSeverity)
    .map((severity) => `'${severity}'`)
    .join(', ')})`,
)
export class Report {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_reports_user_id')
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Index('IDX_reports_category_id')
  @Column({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @Index('IDX_reports_incident_id')
  @Column({ name: 'incident_id', type: 'uuid', nullable: true })
  incidentId: string | null;

  @Column({ type: 'text' })
  description: string;

  @Index('IDX_reports_location', { spatial: true })
  @Column({ type: 'geography', spatialFeatureType: 'Point', srid: 4326 })
  location: Point;

  @Index('IDX_reports_verification_status')
  @Column({
    name: 'verification_status',
    type: 'varchar',
    default: ReportVerificationStatus.PENDING,
  })
  verificationStatus: ReportVerificationStatus;

  @Column({ type: 'varchar', nullable: true })
  severity: ReportSeverity | null;

  @Index('IDX_reports_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @ManyToOne(() => User, (user) => user.reports, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_reports_user_id',
  })
  user: Relation<User>;

  @ManyToOne(() => IncidentCategory, (category) => category.reports, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'FK_reports_category_id',
  })
  category: Relation<IncidentCategory>;

  @ManyToOne(() => Incident, (incident) => incident.reports, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'incident_id',
    foreignKeyConstraintName: 'FK_reports_incident_id',
  })
  incident: Relation<Incident> | null;

  @OneToMany(() => ReportEvidence, (evidence) => evidence.report)
  evidences: Relation<ReportEvidence[]>;
}
