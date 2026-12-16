import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';

import { Report } from './report.entity.js';

@Entity('report_evidences')
@Check('CK_report_evidences_file_size', '"file_size" >= 0')
export class ReportEvidence {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_report_evidences_report_id')
  @Column({ name: 'report_id', type: 'uuid' })
  reportId: string;

  @Column({ name: 'storage_key', type: 'varchar' })
  storageKey: string;

  @Column({ name: 'mime_type', type: 'varchar' })
  mimeType: string;

  @Column({ name: 'file_size', type: 'bigint' })
  fileSize: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => Report, (report) => report.evidences, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'report_id',
    foreignKeyConstraintName: 'FK_report_evidences_report_id',
  })
  report: Relation<Report>;
}
