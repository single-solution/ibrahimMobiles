import { RETURN_PHOTO_CONTENT_TYPES, RETURN_PHOTO_MAX_BYTES } from "@store/shared";

import type { CustomerUploadRule } from "@/lib/uploads/customerPresign";

/** Customer photos attached to return / warranty claims. */
export const RETURN_PHOTO_UPLOAD_RULE: CustomerUploadRule = {
	purpose: "return-requests",
	allowedContentTypes: RETURN_PHOTO_CONTENT_TYPES,
	maxBytes: RETURN_PHOTO_MAX_BYTES,
};
