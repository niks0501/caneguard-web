// A dev-server path, not an import: an imported asset is emitted into the production build even when the mock code is tree-shaken away.
const syntheticSugarcaneRustImage = "/src/assets/synthetic-sugarcane-rust.png";
import type { DiseaseReport, ReportLifecycle } from "../../domain/report.types";
import { legacyLifecycleForReviewStatus } from "../api/mappers/lifecycle.mapper";

const commonSymptoms = {
  downy: [
    { id: "s1", label: "White streaks visible on younger leaves", answer: "yes" },
    { id: "s2", label: "Leaf growth appears narrow or distorted", answer: "yes" },
    { id: "s3", label: "Powdery growth visible below the leaf", answer: "not_sure" },
  ],
  smut: [
    { id: "s1", label: "Dark whip-like growth visible at the stalk tip", answer: "yes" },
    { id: "s2", label: "Affected stalks appear thinner than nearby plants", answer: "yes" },
    { id: "s3", label: "Multiple side shoots are present", answer: "no" },
  ],
  rust: [
    { id: "s1", label: "Orange or brown spots visible on leaves", answer: "yes" },
    { id: "s2", label: "Spots are concentrated on older leaves", answer: "yes" },
    { id: "s3", label: "Leaf surface feels rough around the spots", answer: "not_sure" },
  ],
} as const;

const nasugbuLocations = [
  { barangay: "Balaytigui", latitude: 14.1260, longitude: 120.6039 },
  { barangay: "Bucana", latitude: 14.0678, longitude: 120.6267 },
  { barangay: "Banilad", latitude: 14.0730, longitude: 120.7408 },
  { barangay: "Bilaran", latitude: 14.0487, longitude: 120.6846 },
  { barangay: "Bulihan", latitude: 14.1552, longitude: 120.6540 },
  { barangay: "Bunducan", latitude: 14.1069, longitude: 120.6521 },
  { barangay: "Butucan", latitude: 14.1394, longitude: 120.6805 },
  { barangay: "Calayo", latitude: 14.1461, longitude: 120.6141 },
] as const;

const sourceReports: DiseaseReport[] = [
  {
    uuid: "00000000-0000-4000-8000-000000000001",
    referenceCode: "CG-2026-0718",
    barangay: "Balaytigui",
    province: "Batangas",
    municipality: "Nasugbu",
    observedAt: "2026-07-18T08:12:00+08:00",
    farmReference: "Block MBN-14",
    farmerOrFarmOwnerName: "Roberto Mendoza",
    submittedByName: "Ramon Dela Cruz",
    submitterRole: "field_reporter",
    detailRequestFlag: "received",
    capturedAt: "2026-07-18T07:42:00+08:00",
    submittedAt: "2026-07-18T09:16:00+08:00",
    predictedDisease: "mosaic",
    mismatchReported: true,
    confidence: 0.87,
    imageStatus: "available",
    symptoms: commonSymptoms.downy.map((symptom) => ({ ...symptom })),
    fieldNotes: "Symptoms first noticed after three days of intermittent rain.",
    reviewStatus: "submitted_unverified",
  },
  {
    uuid: "00000000-0000-4000-8000-000000000002",
    referenceCode: "CG-2026-0717",
    barangay: "San Isidro",
    farmReference: "SITIO 3 / Plot 08",
    submittedByName: "Elena Ramos",
    submitterRole: "field_reporter",
    detailRequestFlag: "requested",
    capturedAt: "2026-07-17T15:20:00+08:00",
    submittedAt: "2026-07-17T16:02:00+08:00",
    predictedDisease: "smut",
    confidence: 0.93,
    imageStatus: "available",
    symptoms: commonSymptoms.smut.map((symptom) => ({ ...symptom })),
    fieldNotes: "One cluster observed near the eastern access path.",
    reviewStatus: "for_field_validation",
    reviewNotes: "Coordinate an on-site observation with the assigned field team.",
    reviewedBy: "Maria Santos",
    reviewedAt: "2026-07-18T08:30:00+08:00",
    fieldValidationAssignment: {
      uuid: "00000000-0000-4000-8000-000000000201",
      assignee: {
        uuid: "00000000-0000-4000-8000-000000000100",
        name: "Maria Santos",
      },
      assignedBy: {
        uuid: "00000000-0000-4000-8000-000000000100",
        name: "Maria Santos",
      },
      targetVisitDate: "2026-07-22",
      activatedAt: "2026-07-18T08:35:00+08:00",
      updatedAt: "2026-07-18T08:35:00+08:00",
    },
    reviewEvents: [
      {
        id: 1,
        actor: {
          uuid: "00000000-0000-4000-8000-000000000100",
          name: "Maria Santos",
        },
        actionTaken: null,
        authorityClassifiedCondition: "smut",
        verificationOutcome: "verified",
        notes: "Coordinate an on-site observation with the assigned field team.",
        caseState: "open",
        createdAt: "2026-07-18T08:30:00+08:00",
      },
    ],
  },
  {
    uuid: "00000000-0000-4000-8000-000000000003",
    referenceCode: "CG-2026-0715",
    barangay: "Poblacion",
    submittedByName: "Joel Mendoza",
    submitterRole: "field_reporter",
    capturedAt: "2026-07-15T10:05:00+08:00",
    submittedAt: "2026-07-15T10:19:00+08:00",
    predictedDisease: "rust",
    confidence: 0.78,
    imageStatus: "available",
    symptoms: commonSymptoms.rust.map((symptom) => ({ ...symptom })),
    reviewStatus: "verified_by_staff",
    reviewNotes: "Observation logged for comparison with the next field visit.",
    reviewedBy: "Maria Santos",
    reviewedAt: "2026-07-16T09:12:00+08:00",
    reviewEvents: [
      {
        id: 1,
        actor: {
          uuid: "00000000-0000-4000-8000-000000000100",
          name: "Maria Santos",
        },
        actionTaken: "advisory_provided",
        authorityClassifiedCondition: "rust",
        verificationOutcome: "verified",
        notes: "Observation logged for comparison with the next field visit.",
        caseState: "closed",
        createdAt: "2026-07-16T09:12:00+08:00",
      },
    ],
  },
  {
    uuid: "00000000-0000-4000-8000-000000000004",
    referenceCode: "CG-2026-0714",
    barangay: "Maligaya",
    farmReference: "Farm MG-22",
    farmerOrFarmOwnerName: "R. Mendoza",
    submittedByName: "Ana Villareal",
    submitterRole: "field_reporter",
    capturedAt: "2026-07-14T06:58:00+08:00",
    submittedAt: "2026-07-14T14:44:00+08:00",
    predictedDisease: "mosaic",
    confidence: 0.66,
    imageStatus: "pending_sync",
    symptoms: [
      { id: "s1", label: "Irregular light and dark bands visible", answer: "yes" },
      { id: "s2", label: "Leaf growth appears reduced", answer: "not_sure" },
      { id: "s3", label: "Similar markings appear on nearby plants", answer: "yes" },
    ],
    fieldNotes: "Network connection was weak during submission.",
    reviewStatus: "submitted_unverified",
  },
  {
    uuid: "00000000-0000-4000-8000-000000000005",
    referenceCode: "CG-2026-0712",
    barangay: "Mabini",
    farmReference: "Block MBN-02",
    submittedByName: "Pedro Lim",
    submitterRole: "field_reporter",
    capturedAt: "2026-07-12T13:14:00+08:00",
    submittedAt: "2026-07-12T13:31:00+08:00",
    predictedDisease: "healthy",
    confidence: 0.91,
    imageStatus: "available",
    symptoms: [
      { id: "s1", label: "Visible spots, streaks, or lesions", answer: "no" },
      { id: "s2", label: "Unusual growth or deformation", answer: "no" },
      { id: "s3", label: "Signs of drying beyond normal aging", answer: "no" },
    ],
    reviewStatus: "resolved",
    reviewNotes: "No follow-up requested based on the submitted observations.",
    reviewedBy: "Maria Santos",
    reviewedAt: "2026-07-13T11:45:00+08:00",
  },
  {
    uuid: "00000000-0000-4000-8000-000000000006",
    referenceCode: "CG-2026-0710",
    barangay: "San Roque",
    submittedByName: "Liza Navarro",
    submitterRole: "field_reporter",
    capturedAt: "2026-07-10T16:36:00+08:00",
    submittedAt: "2026-07-11T08:21:00+08:00",
    predictedDisease: "mosaic",
    confidence: 0.42,
    imageStatus: "unavailable",
    symptoms: [
      { id: "s1", label: "Leaf discoloration is visible", answer: "yes" },
      { id: "s2", label: "A distinct pattern can be identified", answer: "not_sure" },
      { id: "s3", label: "The whole plant is visible in the image", answer: "no" },
    ],
    fieldNotes: "Photo could not be restored after the device synchronized.",
    reviewStatus: "unable_to_verify",
    reviewNotes: "Request a clearer image showing both the leaf and the full stalk.",
    reviewedBy: "Maria Santos",
    reviewedAt: "2026-07-11T10:04:00+08:00",
  },
  {
    uuid: "00000000-0000-4000-8000-000000000007",
    referenceCode: "CG-2026-0709",
    barangay: "Poblacion",
    farmReference: "Block DLA-07",
    farmerOrFarmOwnerName: "Dante Alonzo",
    submittedByName: "Noel Garcia",
    submitterRole: "field_reporter",
    capturedAt: "2026-07-09T09:10:00+08:00",
    submittedAt: "2026-07-09T09:18:00+08:00",
    predictedDisease: "rust",
    confidence: 0.84,
    imageStatus: "available",
    symptoms: commonSymptoms.rust.map((symptom) => ({ ...symptom })),
    fieldNotes: "Observed on older leaves in two adjacent rows.",
    reviewStatus: "for_field_validation",
    reviewNotes: "Needs validator inspection to confirm leaf rust spread.",
    reviewedBy: "Maria Santos",
    reviewedAt: "2026-07-10T14:00:00+08:00",
    reviewEvents: [
      {
        id: 1,
        actor: {
          uuid: "00000000-0000-4000-8000-000000000100",
          name: "Maria Santos",
        },
        actionTaken: null,
        authorityClassifiedCondition: "rust",
        verificationOutcome: "not_determined",
        notes: "Needs validator inspection to confirm leaf rust spread.",
        caseState: "open",
        createdAt: "2026-07-10T14:00:00+08:00",
      },
    ],
  },
  {
    uuid: "00000000-0000-4000-8000-000000000008",
    referenceCode: "CG-2026-0706",
    barangay: "San Isidro",
    submittedByName: "Carlo Reyes",
    submitterRole: "field_reporter",
    capturedAt: "2026-07-06T11:48:00+08:00",
    submittedAt: "2026-07-06T12:32:00+08:00",
    predictedDisease: "mosaic",
    confidence: 0.72,
    imageStatus: "available",
    symptoms: commonSymptoms.downy.map((symptom) => ({ ...symptom })),
    reviewStatus: "verified_by_staff",
    reviewNotes: "Retain for monitoring; no immediate field action recorded.",
    reviewedBy: "Maria Santos",
    reviewedAt: "2026-07-07T08:50:00+08:00",
  },
];

// The seeded synthetic evidence is already part of the repository and keeps
// mock-mode screenshots representative of the real report-image experience.
// Mock rows carry the same lifecycle dimensions the API returns so the
// reviewer queue derives the same six-state status in mock mode.
function mockLifecycle(report: DiseaseReport): ReportLifecycle {
  const lifecycle = legacyLifecycleForReviewStatus(report.reviewStatus);

  return report.reviewStatus === "for_field_validation"
    ? { ...lifecycle, fieldValidationState: "assigned" }
    : lifecycle;
}

export const mockReports: DiseaseReport[] = /* @__PURE__ */ sourceReports.map((report, index) => {
  const location = nasugbuLocations[index % nasugbuLocations.length];
  const localReport: DiseaseReport = {
    ...report,
    lifecycle: report.lifecycle ?? mockLifecycle(report),
    barangay: location.barangay,
    province: "Batangas",
    municipality: "Nasugbu",
    finalLatitude: location.latitude,
    finalLongitude: location.longitude,
    locationSource: "gps",
    gpsAccuracy: 8.5,
  };

  return localReport.imageStatus === "available"
    ? { ...localReport, imageUrl: syntheticSugarcaneRustImage }
    : localReport;
});
