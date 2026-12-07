import { z } from "zod";
import { ApiError } from "../api/ApiError";
import { axiosClient } from "../api/axiosClient";
import { initializeCsrf } from "../auth/auth.api";

const advisoryListSchema = z.object({
  data: z.array(z.object({ uuid: z.uuid(), code: z.string(), title: z.string(), content: z.string(), status: z.string() })),
});
/** Only validated advisories can be sent to a farmer; drafts and retired ones never appear. */
export async function listValidatedAdvisories(signal?: AbortSignal) {
  const { data } = advisoryListSchema.parse((await axiosClient.get("/api/v1/advisories", { signal })).data);
  return data.filter(advisory => advisory.status === "validated");
}

export const broadcastSchema = z.object({
  uuid: z.uuid(),
  advisory: z.object({ uuid: z.uuid(), code: z.string(), title: z.string() }),
  headline_tl: z.string(), headline_en: z.string(), body_tl: z.string(), body_en: z.string(),
  machine_translated: z.enum(["tl", "en", "both"]).nullable().optional(),
  barangays: z.array(z.string()).nullable(),
  published_at: z.string(), expires_at: z.string(), retired_at: z.string().nullable(),
  live: z.boolean(), reach: z.number().int(),
});
export type FarmerBroadcast = z.infer<typeof broadcastSchema>;

export const broadcastReachMetaSchema = z.object({
  total_verified_farmers: z.number().int().nonnegative(),
  /** Verified farmers with no home barangay: only an all-barangays broadcast reaches them. */
  unhomed_farmers: z.number().int().nonnegative().default(0),
  barangay_counts: z.record(z.string(), z.number().int().nonnegative()),
});
export type BroadcastReachMeta = z.infer<typeof broadcastReachMetaSchema>;

export interface FarmerBroadcastListResult {
  items: FarmerBroadcast[];
  meta: BroadcastReachMeta | null;
}

export type BroadcastCommand = {
  advisory_uuid: string; headline_tl: string; headline_en: string; body_tl: string; body_en: string;
  machine_translated?: "tl" | "en" | "both" | null;
  all_barangays: boolean; barangays: string[]; expires_in_days: number;
};

export const translateBroadcastSchema = z.object({
  headline: z.string(),
  body: z.string(),
  target_lang: z.enum(["tl", "en"]),
});
export type TranslateBroadcastResult = z.infer<typeof translateBroadcastSchema>;

/** The most the list returns; older broadcasts are kept but not shown. */
export const BROADCAST_HISTORY_CAP = 50;
/** Broadcasts share the farmer advisories switch, which answers 503 FEATURE_PAUSED when off. */
export function isBroadcastsPaused(failure: unknown): boolean {
  return failure instanceof ApiError && failure.status === 503;
}
export const BROADCASTS_PAUSED = "Broadcasts are paused right now. Nothing is lost; try again later.";

export async function listFarmerBroadcasts(signal?: AbortSignal): Promise<FarmerBroadcastListResult> {
  const parsed = z.object({
    data: z.array(broadcastSchema),
    meta: broadcastReachMetaSchema.optional(),
  }).parse((await axiosClient.get("/api/v1/farmer-broadcasts", { signal })).data);
  return { items: parsed.data, meta: parsed.meta ?? null };
}
export async function publishFarmerBroadcast(command: BroadcastCommand) {
  await initializeCsrf();
  return z.object({ data: broadcastSchema }).parse((await axiosClient.post("/api/v1/farmer-broadcasts", command)).data).data;
}
export async function retireFarmerBroadcast(uuid: string) {
  await initializeCsrf();
  return z.object({ data: broadcastSchema }).parse((await axiosClient.post(`/api/v1/farmer-broadcasts/${encodeURIComponent(uuid)}/retire`)).data).data;
}
export async function translateFarmerBroadcast(command: {
  source_lang: "en" | "tl";
  target_lang: "en" | "tl";
  headline: string;
  body: string;
}): Promise<TranslateBroadcastResult> {
  await initializeCsrf();
  return z.object({ data: translateBroadcastSchema }).parse(
    (await axiosClient.post("/api/v1/farmer-broadcasts/translate", command)).data,
  ).data;
}
