/**
 * Server-safe allowlist sanitizer for admin-authored policy HTML — pure
 * string processing, no DOM, no dependencies, so both apps can run it on the
 * server (admin on write, storefront before render).
 *
 * `sanitizePolicyHtml` (DOMPurify) needs a DOM, so it only runs in the
 * browser. This mirrors the same policy — tags h2, h3, p, br,
 * strong, em, ul, ol, li, a, blockquote; attributes href/target/rel on links
 * only — so the stored value is already clean before it reaches any
 * renderer. Everything outside the allowlist is dropped (text is kept, except
 * inside script-like containers which are removed with their contents).
 *
 * Editor output from `execCommand` is normalised onto the allowlist:
 * `b` → `strong`, `i` → `em`, `div` → `p`.
 */

const ALLOWED_TAGS = new Set(["h2", "h3", "p", "br", "strong", "em", "ul", "ol", "li", "a", "blockquote"]);
const TAG_ALIASES: Record<string, string> = { b: "strong", i: "em", div: "p" };
const VOID_TAGS = new Set(["br"]);
/** Containers whose contents are never text a policy needs. */
const DROP_WITH_CONTENT = ["script", "style", "iframe", "object", "embed", "template", "noscript", "textarea", "title", "svg", "math", "xmp", "noembed", "noframes"];

const SAFE_HREF = /^(?:https?:|mailto:|tel:|\/(?!\/)|#)/i;
const TAG_PATTERN = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE_PATTERN = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function escapeText(text: string): string {
	return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
	return value
		.replace(/&(?!(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;")
		.replace(/"/g, "&quot;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

function decodeEntities(value: string): string {
	return value
		.replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
		.replace(/&#(\d+);?/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
		.replace(/&colon;/gi, ":")
		.replace(/&tab;/gi, "\t")
		.replace(/&newline;/gi, "\n")
		.replace(/&amp;/gi, "&");
}

function isSafeHref(raw: string): boolean {
	// Strip control characters, whitespace and DEL (browsers ignore them in schemes).
	const normalised = decodeEntities(raw)
		.replace(/[\s\u007f]+/g, "")
		.replace(/\p{Cc}+/gu, "");
	return SAFE_HREF.test(normalised);
}

function buildAnchorOpenTag(rawAttributes: string): string {
	let href: string | null = null;
	let targetBlank = false;
	for (const match of rawAttributes.matchAll(ATTRIBUTE_PATTERN)) {
		const name = match[1]?.toLowerCase();
		const value = (match[2] ?? match[3] ?? match[4] ?? "").trim();
		if (name === "href" && value && isSafeHref(value)) {
			href = value;
		} else if (name === "target" && value.toLowerCase() === "_blank") {
			targetBlank = true;
		}
	}
	if (!href) {
		return "<a>";
	}
	return targetBlank ? `<a href="${escapeAttribute(href)}" target="_blank" rel="noopener noreferrer">` : `<a href="${escapeAttribute(href)}">`;
}

export function sanitizePolicyHtmlServer(html: string): string {
	if (!html.trim()) {
		return "";
	}
	let input = html
		.replace(/<!--[\s\S]*?(?:-->|$)/g, "")
		.replace(/<!\[CDATA\[[\s\S]*?(?:\]\]>|$)/gi, "")
		.replace(/<![^>]*>/g, "");
	for (const tag of DROP_WITH_CONTENT) {
		input = input.replace(new RegExp(`<${tag}\\b[\\s\\S]*?(?:<\\/${tag}\\s*>|$)`, "gi"), "");
	}

	let output = "";
	let cursor = 0;
	for (const match of input.matchAll(TAG_PATTERN)) {
		const index = match.index ?? 0;
		output += escapeText(input.slice(cursor, index));
		cursor = index + match[0].length;

		const isClosing = match[1] === "/";
		const rawName = (match[2] ?? "").toLowerCase();
		const name = TAG_ALIASES[rawName] ?? rawName;
		if (!ALLOWED_TAGS.has(name)) {
			continue;
		}
		if (isClosing) {
			if (!VOID_TAGS.has(name)) {
				output += `</${name}>`;
			}
			continue;
		}
		output += name === "a" ? buildAnchorOpenTag(match[3] ?? "") : `<${name}>`;
	}
	output += escapeText(input.slice(cursor));
	return output.trim();
}
