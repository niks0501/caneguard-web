import type {
  ActionTaken,
  AuthorityClassifiedCondition,
  DiseaseKey,
  LocationSource,
  LocationUnavailableReason,
  MeasurementProvenance,
  ReportLifecycle,
  ReviewStatus,
  FollowUpOutcome,
} from "./report.types";
import type { FieldValidationQueue } from "./operationalQueue";
import type { WorkflowStatus } from "./workflowStatus";

export interface FieldReporter {
  uuid: string;
  name: string;
}

export interface FieldValidationFilters {
  queue?: FieldValidationQueue;
  /** Older links only; the filter bar uses `workflowStatus`, the same five statuses Cases uses. */
  status?: ReviewStatus;
  workflowStatus?: WorkflowStatus;
  disease?: DiseaseKey;
  barangay?: string;
  dateFrom?: string;
  dateTo?: string;
  dueFrom?: string;
  dueTo?: string;
  assignment?: "all" | "mine" | "unassigned";
  page?: number;
  limit?: number;
}

export interface FieldValidationMapProperties {
  uuid: string;
  locationGroupKey?: string;
  locationGroupSize?: number;
  locationGroupCoordinates?: [number, number];
  referenceCode: string;
  barangay: string;
  province: string | null;
  municipality: string | null;
  farmReference?: string | null;
  observedAt: string | null;
  submittedAt: string;
  firstReviewedAt?: string | null;
  predictedDisease: DiseaseKey | null;
  confidence: number | null;
  reviewStatus: ReviewStatus;
  lifecycle?: ReportLifecycle;
  fieldValidationCompleted?: boolean;
  authorityClassifiedCondition?: AuthorityClassifiedCondition | null;
  actionTaken?: ActionTaken | null;
  mismatchReported?: boolean | null;
  scheduledRevisit?: boolean;
  locationSource: LocationSource | null;
  locationUnavailable?: boolean;
  gpsAccuracy: number | null;
  plotAreaHectares?: number | null;
  plotAreaMeasurement?: MeasurementProvenance | null;
  affectedAreaHectares: number | null;
  affectedAreaMeasurement?: MeasurementProvenance | null;
  affectedPortionPercent: number | null;
  affectedPortionMeasurement?: MeasurementProvenance | null;
}

export interface FieldValidationMapFeature {
  type: "Feature";
  id: string;
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: FieldValidationMapProperties;
}

export interface FieldValidationMapData {
  type: "FeatureCollection";
  features: FieldValidationMapFeature[];
  metadata: {
    totalCount: number;
    locatedCount: number;
    unlocatedCount: number;
    needVisitCount?: number;
    overdueCount?: number;
    limit: number;
    returnedCount: number;
    truncated: boolean;
  };
}

export interface FieldValidationQueueItem {
  uuid: string;
  reviewVersion?: number;
  referenceCode: string;
  barangay: string;
  province: string | null;
  municipality: string | null;
  observedAt: string | null;
  submittedAt: string;
  predictedDisease: DiseaseKey | null;
  confidence: number | null;
  reviewStatus: ReviewStatus;
  lifecycle?: ReportLifecycle;
  targetVisitDate?: string | null;
  /** The round the visit lives in; present when a visit exists to edit in place. */
  assignmentUuid?: string | null;
  assignee?: { uuid: string; name: string } | null;
  scheduledRevisit?: boolean;
  followUpOutcome?: FollowUpOutcome | null;
  finalLatitude: number | null;
  finalLongitude: number | null;
  locationSource: LocationSource | null;
  locationUnavailable?: boolean;
  locationUnavailableReason?: LocationUnavailableReason | null;
  gpsAccuracy: number | null;
  plotAreaHectares?: number | null;
  plotAreaMeasurement?: MeasurementProvenance | null;
  affectedAreaHectares: number | null;
  affectedAreaMeasurement?: MeasurementProvenance | null;
  affectedPortionPercent: number | null;
  affectedPortionMeasurement?: MeasurementProvenance | null;
}

export interface FieldValidationQueueData {
  queue?: FieldValidationQueue;
  count: number;
  total?: number;
  page?: number;
  perPage?: number;
  oldest: FieldValidationQueueItem | null;
  items: FieldValidationQueueItem[];
}
