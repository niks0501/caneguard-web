import { z } from "zod";
import { ApiError } from "../api/ApiError";
import { axiosClient } from "../api/axiosClient";
import { initializeCsrf } from "../auth/auth.api";

export const inquiryStatuses = { new: "New", reviewing: "Reviewing", replied: "Replied" } as const;
export type InquiryStatus = keyof typeof inquiryStatuses;
export const concernLabels: Record<string, string> = {
  spreading: "Spreading to other leaves",
  changed_since_last: "Changed since last check",
  new_leaves: "New leaves affected",
  want_to_be_sure: "Wants to be sure",
};
export const hintLabels: Record<string, string> = { healthy: "Healthy", mosaic: "Mosaic", rust: "Rust", rssi: "RSSI", smut: "Smut", uncertain: "Uncertain" };

const photoSchema = z.object({ position: z.number().int(), url: z.string(), content_type: z.string(), bytes: z.number().int() });
const followupSchema = z.object({
  uuid: z.uuid(), round: z.number().int().positive(), requested: z.enum(["information", "photo", "both"]),
  prompt: z.string(), state: z.enum(["waiting", "answered", "withdrawn"]),
  created_at: z.string().nullable(), answered_at: z.string().nullable(), withdrawn_at: z.string().nullable(),
  answer: z.string().nullable(), missing_information: z.boolean(), missing_photo: z.boolean(),
  photo: z.object({ url: z.string(), content_type: z.string(), bytes: z.number().int() }).nullable(),
});
const replySchema = z.object({
  uuid: z.uuid(), kind: z.enum(["advice", "note"]), body: z.string(), advisory_title: z.string().nullable(),
  // Null on replies sent before the structured fields existed; `body` is then the whole text.
  advisory_content_snapshot: z.string().nullable().optional(), officer_note: z.string().nullable().optional(),
  created_at: z.string().nullable(), author_name: z.string().nullable().optional(),
});
export const inquirySchema = z.object({
  uuid: z.uuid(),
  status: z.enum(["new", "reviewing", "replied"]),
  lock_version: z.number().int().positive(),
  farmer: z.object({ uuid: z.uuid(), name: z.string() }),
  barangay: z.string(),
  landmark: z.string().nullable(),
  concern: z.string().nullable(),
  note: z.string().nullable(),
  ai_hint: z.object({ label: z.string(), confidence_percent: z.number().nullable(), verified: z.literal(false) }).nullable(),
  photos: z.array(photoSchema),
  replies: z.array(replySchema),
  followup_state: z.enum(["waiting", "answered", "withdrawn"]).nullable().optional(),
  followups: z.array(followupSchema).optional(),
  followups_enabled: z.boolean().optional(),
  reviewed_by: z.string().nullable(),
  created_at: z.string().nullable(),
  replied_at: z.string().nullable(),
});
export type FarmerInquiry = z.infer<typeof inquirySchema>;
const listSchema = z.object({
  data: z.array(inquirySchema),
  meta: z.object({
    page: z.number().int(), per_page: z.number().int(), total: z.number().int(), waiting: z.number().int(),
    // Optional so an older server still parses; a missing object hides the pill counts.
    counts: z.object({ new: z.number().int(), reviewing: z.number().int(), replied: z.number().int() }).optional(),
  }),
});
const oneSchema = z.object({ data: inquirySchema });
export type InquiryCounts = NonNullable<z.infer<typeof listSchema>["meta"]["counts"]>;
export type InquirySort = "waiting" | "-created_at";
export type InquiryFilters = { page: number; status: "" | InquiryStatus; barangay: string; sort?: InquirySort; search?: string };

export async function listFarmerInquiries(filters: InquiryFilters, signal?: AbortSignal) {
  const params = { page: filters.page, status: filters.status || undefined, barangay: filters.barangay || undefined, sort: filters.sort && filters.sort !== "waiting" ? filters.sort : undefined, search: filters.search || undefined };
  return listSchema.parse((await axiosClient.get("/api/v1/farmer-inquiries", { params, signal })).data);
}
/** Every request matching the filters, not one page. `page` is never sent. */
export type FarmerInquiryExport = { blob: Blob; filename: string };
const FALLBACK_EXPORT_NAME = "caneguard-farmer-requests.csv";
/** The server names the file with its date; fall back only if the header is missing or odd. */
export function exportFilename(disposition: unknown): string {
  if (typeof disposition !== "string") return FALLBACK_EXPORT_NAME;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const name = match?.[1]?.trim();
  return name && /^[\w.-]+\.csv$/i.test(name) ? name : FALLBACK_EXPORT_NAME;
}
export async function exportFarmerInquiries(filters: Omit<InquiryFilters, "page">): Promise<FarmerInquiryExport> {
  const params = { status: filters.status || undefined, barangay: filters.barangay || undefined, sort: filters.sort && filters.sort !== "waiting" ? filters.sort : undefined, search: filters.search || undefined };
  const response = await axiosClient.get<ArrayBuffer>("/api/v1/farmer-inquiries/export", { params, responseType: "arraybuffer" });
  const type = response.headers["content-type"];
  return {
    blob: new Blob([response.data], { type: typeof type === "string" ? type : "text/csv;charset=utf-8" }),
    filename: exportFilename(response.headers["content-disposition"]),
  };
}
/** The office list, export and replies answer 503 FEATURE_PAUSED while farmer requests are switched off. */
export function isFarmerRequestsPaused(failure: unknown): boolean {
  return failure instanceof ApiError && failure.status === 503;
}
export const FARMER_REQUESTS_PAUSED = "Farmer requests are paused right now. Nothing is lost; try again later.";
export async function getFarmerInquiry(uuid: string) {
  return oneSchema.parse((await axiosClient.get(`/api/v1/farmer-inquiries/${encodeURIComponent(uuid)}`)).data).data;
}
export async function startInquiryReview(uuid: string, expectedLockVersion: number) {
  await initializeCsrf();
  return oneSchema.parse((await axiosClient.post(`/api/v1/farmer-inquiries/${encodeURIComponent(uuid)}/review`, { expected_lock_version: expectedLockVersion })).data).data;
}
export async function askForMore(uuid: string, input: { expected_lock_version: number; client_uuid: string; requested: "information" | "photo" | "both"; prompt: string }) {
  await initializeCsrf();
  return oneSchema.parse((await axiosClient.post(`/api/v1/farmer-inquiries/${encodeURIComponent(uuid)}/followups`, input)).data).data;
}
export async function withdrawFollowup(uuid: string, round: string, expected_lock_version: number) {
  await initializeCsrf();
  return oneSchema.parse((await axiosClient.post(`/api/v1/farmer-inquiries/${encodeURIComponent(uuid)}/followups/${encodeURIComponent(round)}/withdraw`, { expected_lock_version })).data).data;
}
export type InquiryReply = { expected_lock_version: number; advisory_uuid?: string; body?: string };
export async function replyToInquiry(uuid: string, reply: InquiryReply) {
  await initializeCsrf();
  return oneSchema.parse((await axiosClient.post(`/api/v1/farmer-inquiries/${encodeURIComponent(uuid)}/replies`, reply)).data).data;
}

const advisoryListSchema = z.object({
  data: z.array(z.object({ uuid: z.uuid(), code: z.string(), title: z.string(), content: z.string(), status: z.string() })),
});
/** Only validated advisories can be sent to a farmer; drafts and retired ones never appear. */
export async function listValidatedAdvisories(signal?: AbortSignal) {
  const { data } = advisoryListSchema.parse((await axiosClient.get("/api/v1/advisories", { signal })).data);
  return data.filter(advisory => advisory.status === "validated");
}
