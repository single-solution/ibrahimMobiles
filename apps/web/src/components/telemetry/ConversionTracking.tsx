"use client";

import { useEffect } from "react";

import { trackConversion } from "@/lib/analytics/conversions";

const WHATSAPP_LINK_PATTERN = /^https:\/\/(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\//i;

/**
 * Site-wide delegated listener: any click on a WhatsApp link fires a
 * `Contact` conversion (footer, PDP, order pages, chat) without wiring
 * every link individually.
 */
export function ConversionTracking() {
	useEffect(() => {
		function handleClick(event: MouseEvent) {
			const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
			const href = target?.getAttribute("href") ?? "";
			if (WHATSAPP_LINK_PATTERN.test(href)) {
				trackConversion({ name: "contact", channel: "whatsapp" });
			}
		}
		document.addEventListener("click", handleClick, { capture: true });
		return () => document.removeEventListener("click", handleClick, { capture: true });
	}, []);
	return null;
}
