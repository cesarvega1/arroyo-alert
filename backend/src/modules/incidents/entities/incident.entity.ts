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
import { Report } from '../../reports/entities/report.entity.js';
import { IncidentSeverity } from '../enums/incident-severity.enum.js';
import { IncidentStatus } from '../enums/incident-status.enum.js';

@Entity('incidents')
@Check(
  'CK_incidents_status',
  `"status" IN ('${Object.values(IncidentStatus).join("', '")}')`,
)
@Check(
  'CK_incidents_severity',
  `"severity" IN ('${Object.values(IncidentSeverity).join("', '")}')`,
)
export class Incident {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_incidents_category_id')
  @Column({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'text' })
  description: string;

  @Index('IDX_incidents_location', { spatial: true })
  @Column({ type: 'geography', spatialFeatureType: 'Point', srid: 4326 })
  location: Point;

  @Column({ type: 'varchar' })
  severity: IncidentSeverity;

  @Index('IDX_incidents_status')
  @Column({ type: 'varchar', default: IncidentStatus.OPEN })
  status: IncidentStatus;

  @Index('IDX_incidents_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @ManyToOne(() => IncidentCategory, (category) => category.incidents, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'FK_incidents_category_id',
  })
  category: Relation<IncidentCategory>;

  @OneToMany(() => Report, (report) => report.incident)
  reports: Relation<Report[]>;
}
