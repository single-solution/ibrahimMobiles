import { PAYMENT_PROOF_CONTENT_TYPES, PAYMENT_PROOF_MAX_BYTES } from "@store/shared";

import type { CustomerUploadRule } from "@/lib/uploads/customerPresign";

/** Bank-transfer screenshots customers attach to a pending order. */
export const PAYMENT_PROOF_UPLOAD_RULE: CustomerUploadRule = {
	purpose: "payment-proofs",
	allowedContentTypes: PAYMENT_PROOF_CONTENT_TYPES,
	maxBytes: PAYMENT_PROOF_MAX_BYTES,
};
