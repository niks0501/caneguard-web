import type { HarvestOutcome } from "../domain/caneValue.types";
import { ApiError } from "./ApiError";

/** 409 on a harvest write: the record already exists (`exists`) or changed since it was read (`stale`). */
export class HarvestConflictError extends ApiError {
  readonly kind: "exists" | "stale";
  readonly current: HarvestOutcome;

  constructor(message: string, kind: "exists" | "stale", current: HarvestOutcome, cause?: unknown) {
    super(message, { status: 409, code: kind === "exists" ? "HARVEST_EXISTS" : "HARVEST_VERSION_MISMATCH", cause });
    this.name = "HarvestConflictError";
    this.kind = kind;
    this.current = current;
  }
}
