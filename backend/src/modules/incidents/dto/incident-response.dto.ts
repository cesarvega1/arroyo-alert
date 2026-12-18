import type { Incident } from '../entities/incident.entity.js';

export function toIncidentResponse(incident: Incident) {
  const [longitude, latitude] = incident.location.coordinates;
  return {
    id: incident.id,
    categoryId: incident.categoryId,
    title: incident.title,
    description: incident.description,
    latitude,
    longitude,
    severity: incident.severity,
    status: incident.status,
    createdAt: incident.createdAt.toISOString(),
    updatedAt: incident.updatedAt.toISOString(),
    resolvedAt: incident.resolvedAt?.toISOString() ?? null,
  };
}

export type IncidentResponseDto = ReturnType<typeof toIncidentResponse>;
