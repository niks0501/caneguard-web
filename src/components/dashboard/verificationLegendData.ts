import type { VerificationOutcomeSplit } from "../../domain/dashboard.types";

export const verificationLabels: Record<keyof VerificationOutcomeSplit, string> = {
  verified: "Verified by staff",
  unable_to_verify: "Unable to verify",
  not_determined: "Not determined",
};
