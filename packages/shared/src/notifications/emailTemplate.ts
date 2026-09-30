/**
 * Minimal branded HTML wrapper for transactional / staff emails (pure).
 *
 * The plain-text body stays the source of truth (it is also sent as the
 * `text` part); this renders it as escaped paragraphs inside a simple,
 * inline-styled layout that survives Gmail / Outlook. Bare http(s) URLs
 * become links. No remote images or fonts — nothing to block or track.
 */

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const URL_PATTERN = /(https?:\/\/[^\s<]+)/g;

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

function linkify(escapedLine: string): string {
	return escapedLine.replace(URL_PATTERN, (url) => `<a href="${url}" style="color:#1d4ed8;text-decoration:underline;">${url}</a>`);
}

export interface BrandedEmailInput {
	brand: string;
	subject: string;
	text: string;
	/** Optional footer line, e.g. support email / phone. */
	footer?: string;
}

/** Render `text` (blank-line separated paragraphs) as a branded HTML email. */
export function renderBrandedEmailHtml(input: BrandedEmailInput): string {
	const paragraphs = input.text
		.trim()
		.split(/\n{2,}/)
		.map((block) =>
			block
				.split("\n")
				.map((line) => linkify(escapeHtml(line)))
				.join("<br>"),
		)
		.map((block) => `<p style="margin:0 0 14px;line-height:1.55;">${block}</p>`)
		.join("");
	const brand = escapeHtml(input.brand.trim());
	const footer = input.footer?.trim() ? `<p style="margin:0;">${linkify(escapeHtml(input.footer.trim()))}</p>` : "";
	return [
		"<!doctype html>",
		`<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.subject)}</title></head>`,
		"<body style=\"margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#18181b;\">",
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px;"><tr><td align="center">',
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e4e4e7;">',
		`<tr><td style="padding:18px 24px;background:#18181b;color:#fafafa;font-size:16px;font-weight:600;letter-spacing:0.02em;">${brand}</td></tr>`,
		`<tr><td style="padding:24px;font-size:14px;">${paragraphs}</td></tr>`,
		`<tr><td style="padding:14px 24px;border-top:1px solid #e4e4e7;color:#71717a;font-size:12px;">${footer}<p style="margin:${footer ? "6px" : "0"} 0 0;">${brand}</p></td></tr>`,
		"</table></td></tr></table></body></html>",
	].join("");
}

/** `"Brand" <address>` unless the address already carries a display name. */
export function formatFromAddress(address: string, displayName: string): string {
	const trimmed = address.trim();
	const name = displayName.trim().replace(/["\\\r\n]/g, "");
	if (!name || trimmed.includes("<")) {
		return trimmed;
	}
	return `"${name}" <${trimmed}>`;
}
