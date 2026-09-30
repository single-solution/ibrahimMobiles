"use client";

import { useEffect } from "react";
import { installClientErrorReporter } from "@store/shared";

/**
 * Forwards uncaught browser errors and unhandled promise rejections to
 * `POST /api/client-errors` (deduped, max 5 per page load — see
 * `@store/shared` clientErrors.ts). Renders nothing.
 */
export function ClientErrorReporter() {
	useEffect(() => installClientErrorReporter(), []);
	return null;
}
