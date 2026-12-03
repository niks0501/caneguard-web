import { z } from "zod";
import { axiosClient } from "../api/axiosClient";
import { initializeCsrf } from "../auth/auth.api";

export const roleLabels = { reviewer: "Reviewer", admin: "Admin" } as const;
export const accountSchema = z.object({
  uuid: z.uuid(), name: z.string(), email: z.email(),
  role: z.enum(["reviewer", "admin"]), is_active: z.boolean(),
  access_version: z.number().int().positive(),
  // Web account rows say whether the set-password invite is still unused. Optional so an older server still parses.
  invite_pending: z.boolean().optional(),
});
export type AccountCounts = NonNullable<z.infer<typeof listSchema>["meta"]["counts"]>;
export type Account = z.infer<typeof accountSchema>;
export const listSchema = z.object({
  data: z.array(accountSchema),
  meta: z.object({
    page: z.number().int(), per_page: z.number().int(), total: z.number().int(),
    // Whole-directory totals for the tab badges. Optional so an older server still parses.
    counts: z.object({ web: z.number().int(), field: z.number().int(), farmers: z.number().int() }).optional(),
  }),
});
const detailSchema = z.object({ data: accountSchema });
// Read-only detail also covers field inspectors, whose access is managed from the field accounts list.
const readSchema = z.object({ data: accountSchema.extend({ role: z.enum(["reviewer", "admin", "field_reporter", "farmer"]), barangay: z.string().nullable().optional() }) });
const accessSnapshotSchema = z.object({ role: z.string(), is_active: z.boolean() });
export const eventSchema = z.object({
  id: z.number().int(), action: z.string(), outcome: z.string(), actor_name: z.string(), created_at: z.string(),
  before: accessSnapshotSchema.nullable(), after: accessSnapshotSchema.nullable(),
});
const eventsSchema = z.object({ data: z.array(eventSchema) });
export type AccountSortKey = "name" | "-created_at" | "status";
export type AccountsFilters = { page: number; search: string; sort?: AccountSortKey };
export type AccountCommand = { role: Account["role"]; is_active: boolean; expected_access_version: number };

export async function listAccounts(filters: AccountsFilters, signal?: AbortSignal) {
  return listSchema.parse((await axiosClient.get("/api/v1/admin/accounts", { params: filters, signal })).data);
}
export async function getAccount(uuid: string, signal?: AbortSignal) {
  return readSchema.parse((await axiosClient.get(`/api/v1/admin/accounts/${encodeURIComponent(uuid)}`, { signal })).data);
}
export async function getAccountEvents(uuid: string, signal?: AbortSignal) {
  return eventsSchema.parse((await axiosClient.get(`/api/v1/admin/accounts/${encodeURIComponent(uuid)}/events`, { signal })).data);
}
export async function changeAccount(uuid: string, command: AccountCommand, password: string) {
  await initializeCsrf();
  return detailSchema.parse((await axiosClient.patch(`/api/v1/admin/accounts/${encodeURIComponent(uuid)}`, {
    ...command, current_password: password,
  })).data);
}

export const newAccountRoles = { farmer: "Farmer", field_reporter: "Field reporter", reviewer: "Reviewer", admin: "Admin" } as const;
export type NewAccountRole = keyof typeof newAccountRoles;
export type NewAccountCommand = { name: string; email: string; role: NewAccountRole; barangay?: string };
const createdSchema = z.object({
  data: z.object({ uuid: z.uuid(), name: z.string(), email: z.email(), role: z.enum(["farmer", "field_reporter", "reviewer", "admin"]) }),
  invite_sent: z.boolean(),
});
export async function createAccount(command: NewAccountCommand, password: string) {
  await initializeCsrf();
  return createdSchema.parse((await axiosClient.post("/api/v1/admin/accounts", { ...command, current_password: password })).data);
}

export const fieldAccountSchema = accountSchema.extend({
  role: z.literal("field_reporter"),
  invite_pending: z.boolean(),
  email_verified: z.boolean().optional(),
  membership_state: z.enum(["not_issued", "active", "revoked"]),
  allowed_actions: z.array(z.enum(["admit", "replace", "revoke", "restore", "keep_farmer", "defer", "reopen", "transfer"])),
  denial_reasons: z.array(z.string()),
});
export type FieldAccount = z.infer<typeof fieldAccountSchema>;
const fieldListSchema = z.object({ data: z.array(fieldAccountSchema), meta: listSchema.shape.meta });
export type FieldAccessCommand = { operation: "admit" | "revoke" | "restore"; role: FieldAccount["role"]; expected_access_version: number; office_reference: string; idempotency_key: string };

export async function listFieldAccounts(filters: AccountsFilters, signal?: AbortSignal) {
  return fieldListSchema.parse((await axiosClient.get("/api/v1/admin/accounts/field", { params: filters, signal })).data);
}
export async function changeFieldAccess(uuid: string, command: FieldAccessCommand, password: string) {
  await initializeCsrf();
  // The access operation answers with the base account; the row's hints come from the refetched list.
  return z.object({ data: accountSchema.extend({ role: fieldAccountSchema.shape.role }) }).parse((await axiosClient.put(`/api/v1/admin/accounts/${encodeURIComponent(uuid)}/access`, {
    contract_version: "accounts-access-v1", operation: command.operation, desired: { role: command.role, grants: [] },
    current_password: password, office_reference: command.office_reference.trim(),
    idempotency_key: command.idempotency_key, expected_access_version: command.expected_access_version,
  })).data);
}
export async function resendFieldInvite(uuid: string) {
  await initializeCsrf();
  return z.object({ invite_sent: z.boolean() }).parse((await axiosClient.post(`/api/v1/admin/accounts/${encodeURIComponent(uuid)}/invite`)).data);
}

export const farmerStatuses = { invite_pending: "Invite pending", active: "Active", disabled: "Disabled" } as const;
export type FarmerStatus = keyof typeof farmerStatuses;
export const farmerAccountSchema = accountSchema.extend({
  role: z.literal("farmer"),
  barangay: z.string().nullable(),
  invite_pending: z.boolean(),
  email_verified: z.boolean(),
  status: z.enum(["invite_pending", "active", "disabled"]),
  created_at: z.string().nullable(),
});
export type FarmerAccount = z.infer<typeof farmerAccountSchema>;
const farmerListSchema = z.object({ data: z.array(farmerAccountSchema), meta: listSchema.shape.meta });
export type FarmerFilters = { page: number; search: string; barangay: string; status: "" | FarmerStatus; sort?: AccountSortKey };
export type FarmerCommand = { expected_access_version: number; is_active?: boolean; barangay?: string | null };

export async function listFarmerAccounts(filters: FarmerFilters, signal?: AbortSignal) {
  const params = { page: filters.page, search: filters.search, barangay: filters.barangay || undefined, status: filters.status || undefined, sort: filters.sort };
  return farmerListSchema.parse((await axiosClient.get("/api/v1/admin/accounts/farmers", { params, signal })).data);
}
export async function changeFarmerAccount(uuid: string, command: FarmerCommand, password: string) {
  await initializeCsrf();
  return z.object({ data: farmerAccountSchema }).parse((await axiosClient.patch(`/api/v1/admin/accounts/farmers/${encodeURIComponent(uuid)}`, {
    ...command, current_password: password,
  })).data);
}

export async function revokeInspectorMobile(uuid: string, password: string) {
  await initializeCsrf();
  return z.object({ revoked: z.number().int() }).parse((await axiosClient.post(`/api/v1/admin/accounts/${encodeURIComponent(uuid)}/revoke-mobile`, { current_password: password })).data);
}
