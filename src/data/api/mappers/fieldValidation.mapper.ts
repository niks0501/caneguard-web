import type {
  FieldValidationMapData,
  FieldValidationMapFeature,
  FieldValidationQueueData,
  FieldValidationQueueItem,
} from "../../../domain/fieldValidation.types";
import type {
  FieldValidationQueueItemDto,
  MapResponseDto,
} from "../schemas/fieldValidation.schema";
import { mapReportLifecycle } from "./lifecycle.mapper";

function mapQueueItem(dto: FieldValidationQueueItemDto): FieldValidationQueueItem {
  return {
    uuid: dto.uuid,
    reviewVersion: dto.version,
    referenceCode: dto.reference_code,
    barangay: dto.barangay,
    province: dto.province,
    municipality: dto.municipality,
    observedAt: dto.observed_at,
    submittedAt: dto.submitted_at,
    predictedDisease: dto.predicted_label,
    confidence: dto.confidence,
    reviewStatus: dto.review_status,
    lifecycle: mapReportLifecycle(dto.lifecycle, dto.review_status),
    targetVisitDate: dto.target_visit_date ?? null,
    assignmentUuid: dto.assignment_uuid ?? null,
    assignee: dto.assignee
      ? { uuid: dto.assignee.uuid, name: dto.assignee.name }
      : null,
    scheduledRevisit: dto.scheduled_revisit ?? false,
    followUpOutcome: null,
    finalLatitude: dto.final_latitude,
    finalLongitude: dto.final_longitude,
    locationSource: dto.location_source,
    locationUnavailable: dto.location_unavailable,
    locationUnavailableReason: dto.location_unavailable_reason ?? null,
    gpsAccuracy: dto.gps_accuracy,
    plotAreaHectares: dto.plot_area_hectares ?? null,
    plotAreaMeasurement: dto.plot_area_measurement ?? null,
    affectedAreaHectares: dto.affected_area_hectares,
    affectedAreaMeasurement: dto.affected_area_measurement ?? null,
    affectedPortionPercent: dto.affected_portion_percent,
    affectedPortionMeasurement: dto.affected_portion_measurement ?? null,
  };
}

export function mapFieldValidationMap(dto: MapResponseDto): FieldValidationMapData {
  const features: FieldValidationMapFeature[] = dto.features.map((feature) => ({
    type: "Feature",
    id: feature.id,
    geometry: feature.geometry,
    properties: {
      uuid: feature.properties.uuid,
      locationGroupKey: feature.properties.location_group_key ?? feature.properties.uuid,
      locationGroupSize: feature.properties.location_group_size ?? 1,
      locationGroupCoordinates: feature.properties.location_group_coordinates ?? feature.geometry.coordinates,
      referenceCode: feature.properties.reference_code,
      barangay: feature.properties.barangay,
      farmReference: feature.properties.farm_reference ?? null,
      province: feature.properties.province,
      municipality: feature.properties.municipality,
      observedAt: feature.properties.observed_at,
      submittedAt: feature.properties.submitted_at,
      firstReviewedAt: feature.properties.first_reviewed_at ?? null,
      predictedDisease: feature.properties.predicted_label,
      confidence: feature.properties.confidence,
      reviewStatus: feature.properties.review_status,
      lifecycle: mapReportLifecycle(
        feature.properties.lifecycle,
        feature.properties.review_status,
      ),
      fieldValidationCompleted: feature.properties.field_validation_completed ?? false,
      authorityClassifiedCondition:
        feature.properties.authority_classified_condition ?? null,
      actionTaken: feature.properties.action_taken ?? null,
      mismatchReported: feature.properties.mismatch_reported ?? null,
      scheduledRevisit: feature.properties.scheduled_revisit ?? false,
      locationSource: feature.properties.location_source,
      locationUnavailable: feature.properties.location_unavailable ?? false,
      gpsAccuracy: feature.properties.gps_accuracy,
      plotAreaHectares: feature.properties.plot_area_hectares ?? null,
      plotAreaMeasurement: feature.properties.plot_area_measurement ?? null,
      affectedAreaHectares: feature.properties.affected_area_hectares,
      affectedAreaMeasurement: feature.properties.affected_area_measurement ?? null,
      affectedPortionPercent: feature.properties.affected_portion_percent,
      affectedPortionMeasurement: feature.properties.affected_portion_measurement ?? null,
    },
  }));

  return {
    type: "FeatureCollection",
    features,
    metadata: {
      totalCount: dto.metadata.total_count,
      locatedCount: dto.metadata.located_count,
      unlocatedCount: dto.metadata.unlocated_count,
      needVisitCount: dto.metadata.need_visit_count,
      overdueCount: dto.metadata.overdue_count,
      limit: dto.metadata.limit,
      returnedCount: dto.metadata.returned_count,
      truncated: dto.metadata.truncated,
    },
  };
}

export function mapFieldValidationQueue(
  data: {
    queue?: "needs_visit" | "follow_up_due" | "upcoming";
    count: number;
    total?: number;
    page?: number;
    per_page?: number;
    oldest: FieldValidationQueueItemDto | null;
    items: FieldValidationQueueItemDto[];
  },
): FieldValidationQueueData {
  const items = data.items.map(mapQueueItem);
  return {
    queue: data.queue,
    count: data.count,
    total: data.total ?? data.count,
    page: data.page,
    perPage: data.per_page,
    oldest: data.oldest ? mapQueueItem(data.oldest) : null,
    items,
  };
}
