import { formatDateTime } from "../../lib/formatters";

/** 12-hour Asia/Manila date and time, or "Not provided". */
export function formatValidationDate(value: string | null) {
  if (!value) return "Not provided";
  const formatted = Number.isNaN(new Date(value).getTime()) ? "" : formatDateTime(value);
  return formatted || "Not provided";
}
