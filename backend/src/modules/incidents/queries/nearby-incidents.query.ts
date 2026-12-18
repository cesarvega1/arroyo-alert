import type { IncidentSearch } from '../dto/incident-grouping.dto.js';
import { IncidentStatus } from '../enums/incident-status.enum.js';

export function buildNearbyIncidentsQuery(search: IncidentSearch) {
  const parameters = [
    search.longitude,
    search.latitude,
    search.categoryId,
    IncidentStatus.OPEN,
    IncidentStatus.ACTIVE,
    search.radiusMeters,
    search.excludeIncidentId ?? null,
    search.limit,
  ];
  const sql = `
    SELECT i.id, i.category_id AS "categoryId", i.title, i.status, i.severity,
           ST_Y(i.location::geometry) AS latitude,
           ST_X(i.location::geometry) AS longitude,
           ST_Distance(i.location, origin.location) AS "distanceMeters"
    FROM incidents AS i
    CROSS JOIN (
      SELECT ST_SetSRID(ST_MakePoint($1::double precision, $2::double precision), 4326)::geography AS location
    ) AS origin
    WHERE i.category_id = $3::uuid AND i.status IN ($4, $5)
      AND ST_DWithin(i.location, origin.location, $6::double precision)
      AND ($7::uuid IS NULL OR i.id <> $7::uuid)
    ORDER BY "distanceMeters" ASC, i.id ASC
    LIMIT $8
  `;
  return { sql, parameters };
}
