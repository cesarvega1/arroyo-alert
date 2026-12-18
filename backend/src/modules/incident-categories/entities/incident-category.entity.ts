import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import type { Relation } from 'typeorm';

import { Incident } from '../../incidents/entities/incident.entity.js';
import { Report } from '../../reports/entities/report.entity.js';

@Entity('incident_categories')
export class IncidentCategory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'varchar',
    length: 100,
    unique: true,
  })
  name: string;

  @Column({
    type: 'text',
    nullable: true,
  })
  description: string | null;

  @Column({
    name: 'is_active',
    type: 'boolean',
    default: true,
  })
  isActive: boolean;

  @OneToMany(() => Incident, (incident) => incident.category)
  incidents: Relation<Incident[]>;

  @OneToMany(() => Report, (report) => report.category)
  reports: Relation<Report[]>;
}
