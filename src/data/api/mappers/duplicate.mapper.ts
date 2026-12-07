import type {
  PossibleRecentMatch,
  PossibleRecentMatches,
} from "../../../domain/report.types";
import { env } from "../../../config/env";
import { resolveReportImageUrl } from "./report.mapper";
import type {
  PossibleRecentMatchesResponseDto,
  PossibleRecentMatchDto,
} from "../schemas/report.schema";

export function mapPossibleRecentMatch(
  dto: PossibleRecentMatchDto,
): PossibleRecentMatch {
  return {
    uuid: dto.case.uuid,
    referenceCode: dto.case.reference_code,
    submittedAt: dto.case.submitted_at,
    condition: dto.match.condition,
    distanceMeters: dto.match.distance_meters,
    basis: dto.match.basis,
    message: dto.message,
    barangay: dto.case.barangay,
    farmerOrFarmOwnerName: dto.case.farmer_or_farm_owner_name,
    submittedByName: dto.case.submitted_by_name,
    workflowStatus: dto.case.workflow_status,
    imageUrl: resolveReportImageUrl(dto.case.image_url, env.apiBaseUrl) ?? null,
    imageStatus: dto.case.image_status,
    version: dto.case.version,
    linkBlockedReason: dto.case.link_blocked_reason,
    lockedByAnother: dto.case.locked_by_another,
    fieldNotes: dto.case.field_notes,
  };
}

export function mapPossibleRecentMatches(
  dto: PossibleRecentMatchesResponseDto,
): PossibleRecentMatches {
  return {
    matches: dto.data.map(mapPossibleRecentMatch),
    dismissed: (dto.dismissed ?? []).map((item) => ({ uuid: item.case.uuid, referenceCode: item.case.reference_code })),
    message: dto.message,
    possibleMatch: dto.meta.possible_match,
    canSubmit: dto.meta.can_submit,
    assessment: dto.meta.assessment,
    recentWindowHours: dto.meta.recent_window_hours,
    locationRadiusMeters: dto.meta.location_radius_meters,
  };
}
