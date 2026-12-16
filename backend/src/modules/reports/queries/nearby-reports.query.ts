import type { NearbyReportsQueryDto } from '../dto/nearby-reports-query.dto.js';

export function buildNearbyReportsQuery(
  query: NearbyReportsQueryDto,
  ownerId?: string,
) {
  const parameters: (number | string)[] = [
    query.longitude,
    query.latitude,
    query.radiusMeters,
    query.limit,
  ];
  const ownerFilter =
    ownerId === undefined ? '' : 'AND report.user_id = $5::uuid';

  if (ownerId !== undefined) {
    parameters.push(ownerId);
  }

  const sql = `
    SELECT report.id, report.category_id AS "categoryId", report.description,
      ST_Y(report.location::geometry) AS latitude,
      ST_X(report.location::geometry) AS longitude,
      report.verification_status AS "verificationStatus", report.severity,
      report.created_at AS "createdAt", report.updated_at AS "updatedAt",
      ST_Distance(report.location, origin.location) AS "distanceMeters"
    FROM reports AS report
    CROSS JOIN (
      SELECT ST_SetSRID(ST_MakePoint($1::double precision, $2::double precision), 4326)::geography AS location
    ) AS origin
    WHERE ST_DWithin(report.location, origin.location, $3::double precision)
      ${ownerFilter}
    ORDER BY "distanceMeters", report.id
    LIMIT $4
  `;

  return { sql, parameters };
}
