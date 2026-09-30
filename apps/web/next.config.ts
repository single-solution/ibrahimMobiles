import { configureDevDnsResolvers } from "@store/shared/devDns";
import withBundleAnalyzer from "@next/bundle-analyzer";
import type { NextConfig } from "next";
import { storageMediaCspHosts, storageRemoteHostnames, storageUploadCspHosts } from "@store/shared/storageCspHosts";

// Image optimizer workers inherit this process DNS list — must run before Next boots.
configureDevDnsResolvers();

/**
 * Security headers for the **storefront**. Tight CSP, customer-friendly:
 * allows the marketing image hosts (Unsplash, simpleicons) and nothing else.
 *
 * The admin app ships a stricter CSP variant (no third-party image hosts,
 * upload-only) and lives in apps/admin/next.config.ts.
 */
const isProduction = process.env.NODE_ENV === "production";

function nextOutputMode(): NextConfig["output"] {
	return process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined;
}

/** Hosts `MarketingPixels` loads scripts from (inline loaders + `<Script src>`). */
const MARKETING_SCRIPT_HOSTS = ["https://www.googletagmanager.com", "https://connect.facebook.net", "https://analytics.tiktok.com"] as const;

/** Beacon / XHR endpoints the pixels hit after load. */
const MARKETING_CONNECT_HOSTS = [
	"https://www.google-analytics.com",
	"https://region1.google-analytics.com",
	"https://www.googletagmanager.com",
	"https://connect.facebook.net",
	"https://www.facebook.com",
	"https://analytics.tiktok.com",
	"https://analytics-ipv6.tiktok.com",
] as const;

/** Media storage origins from env (`AWS_S3_*`, `CSP_EXTRA_MEDIA_HOSTS`) — see `storage/cspHosts.ts`. */
const STORAGE_MEDIA_HOSTS = storageMediaCspHosts();
/** Bucket origins signed-in customers PUT to with presigned URLs (return / warranty claim photos). */
const STORAGE_UPLOAD_HOSTS = storageUploadCspHosts();

/** Space-joined CSP source list without duplicates (order preserved). */
function uniqueSources(sources: readonly string[]): string {
	return Array.from(new Set(sources)).join(" ");
}

/**
 * Filter params that change the category listing. Document requests
 * carrying any of these are rewritten to the dynamic `/_listing/<category>`
 * variant (server-rendered filtered HTML for crawlers / shared links); soft
 * navigations (`rsc` header) stay on the static `/<category>` page, which
 * resolves filters client-side. Mirrors `FILTER_PARAM_KEYS`
 * (`src/lib/core/filterParams.ts`) minus `attr.*` — rewrite `has` keys are
 * exact, so attribute-only URLs resolve client-side on the static page.
 */
const LISTING_DOCUMENT_FILTER_KEYS = ["brand", "grade", "min", "max", "stock", "sort", "page", "q"] as const;

function buildContentSecurityPolicy(): string {
	// `unsafe-eval` is only needed for Next.js dev tooling (Fast Refresh /
	// source maps). Production bundles never call `eval`, so we drop it
	// there for a tighter policy and slightly faster JIT. `unsafe-inline`
	// stays — Next hydration + admin-configured pixel bootstraps rely on it.
	const scriptSrc = isProduction ? ["'self'", "'unsafe-inline'", ...MARKETING_SCRIPT_HOSTS] : ["'self'", "'unsafe-eval'", "'unsafe-inline'", ...MARKETING_SCRIPT_HOSTS];

	return [
		"default-src 'self'",
		"base-uri 'self'",
		"form-action 'self'",
		"frame-ancestors 'none'",
		"object-src 'none'",
		`script-src ${scriptSrc.join(" ")}`,
		"style-src 'self' 'unsafe-inline'",
		`img-src ${uniqueSources(["'self'", "blob:", "data:", "https:", "https://images.unsplash.com", "https://images.pexels.com", "https://cdn.simpleicons.org", "https://www.facebook.com", ...STORAGE_MEDIA_HOSTS])}`,
		"font-src 'self' data:",
		`connect-src ${uniqueSources(["'self'", ...MARKETING_CONNECT_HOSTS, ...STORAGE_UPLOAD_HOSTS])}`,
		// Grade inspection `<video>` may be hosted on the same R2/CDN hosts as images.
		`media-src ${uniqueSources(["'self'", "blob:", ...STORAGE_MEDIA_HOSTS])}`,
		"manifest-src 'self'",
		// Iframe sources:
		//   - Google Maps embed lives on www.google.com / maps.google.com via the
		//     keyless `output=embed` URL. Without an explicit `frame-src`, the spec
		//     falls back to `default-src 'self'` and Chrome/Firefox block the
		//     <iframe>; only Safari renders it. Both hosts are listed because
		//     Google occasionally 302s `www` → `maps`.
		//   - YouTube inspection videos for `Grade.video` are embedded through
		//     the privacy-enhanced `youtube-nocookie.com` host; the legacy
		//     `youtube.com` host is also allowed in case admins paste a regular
		//     embed link a downstream tool didn't rewrite.
		"frame-src 'self' https://www.google.com https://maps.google.com https://www.youtube-nocookie.com https://www.youtube.com",
		...(isProduction ? ["upgrade-insecure-requests"] : []),
	].join("; ");
}

const baseSecurityHeaders = [
	{ key: "X-XSS-Protection", value: "0" },
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "X-Frame-Options", value: "DENY" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{
		key: "Permissions-Policy",
		value: "camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()",
	},
	{
		key: "Content-Security-Policy",
		value: buildContentSecurityPolicy(),
	},
];

const securityHeaders = isProduction ? [...baseSecurityHeaders, { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : baseSecurityHeaders;

const nextConfig: NextConfig = {
	// `NEXT_OUTPUT=standalone` (set by the Dockerfiles) emits a minimal
	// `server.js` bundle for Docker / VPS / any Node host. Unset = default
	// output, which Vercel and `next start` use.
	output: nextOutputMode(),
	poweredByHeader: false,
	reactStrictMode: true,
	// Don't let `next dev` write AGENTS.md / CLAUDE.md into the app root.
	agentRules: false,
	// Short router cache window keeps back/forward navigation snappy. Server
	// freshness is tag-driven (admin → POST /api/revalidate), not time-driven.
	experimental: {
		staleTimes: {
			dynamic: 30,
			static: 60,
		},
		optimizePackageImports: ["lucide-react", "@store/shared", "@store/ui"],
	},
	// Treat the workspace packages as part of the build so Next.js compiles
	// their TypeScript instead of expecting a published .js bundle.
	transpilePackages: ["@store/db", "@store/shared", "@store/ui"],
	// Keep server-only Node packages OUT of the Webpack bundle so they're
	// resolved at runtime from `node_modules`. Critical for `pino`/
	// `pino-pretty`/`thread-stream` whose internal `lib/worker.js` is spawned
	// via `worker_threads` and breaks when Webpack re-paths it into a vendor
	// chunk (the symptom: `Cannot find module '.next/server/vendor-chunks/lib/
	// worker.js'` followed by "the worker thread exited" in dev).
	serverExternalPackages: ["pino", "pino-pretty", "thread-stream", "pino-abstract-transport", "sonic-boom", "mongoose"],
	images: {
		// Variants are pre-sized WebP served straight from object storage, so the
		// runtime optimizer is unnecessary — disabling it avoids host image-
		// optimization usage/CPU and keeps CDN cache-hit ratio near 100%. (Optimizer-only keys —
		// `formats`, `minimumCacheTTL` — were dead config and are gone.)
		// `qualities` stays: next/image still validates `quality` props against
		// it in dev (must list every quality `ProductImage` passes).
		// `remotePatterns` only matters if the optimizer is re-enabled.
		unoptimized: true,
		qualities: [65, 70, 75, 80, 85],
		remotePatterns: [
			{ protocol: "https", hostname: "images.unsplash.com" },
			{ protocol: "https", hostname: "cdn.simpleicons.org" },
			...storageRemoteHostnames().map((hostname) => ({ protocol: "https" as const, hostname })),
		],
	},
	async headers() {
		return [{ source: "/:path*", headers: securityHeaders }];
	},
	async redirects() {
		// SEO URL hygiene (owned by the SEO workstream — keep self-contained).
		// Redirects run before rewrites and are never re-evaluated on a
		// rewritten path, so the internal-route rules below only ever match
		// *direct* hits on `/_listing/…` / `/_search`, not the rewrites.
		type RedirectRule = { source: string; destination: string; permanent: boolean; has?: Array<{ type: "host"; value: string } | { type: "header"; key: string; value: string }> };
		const rules: RedirectRule[] = [
			{ source: "/wishlist", destination: "/", permanent: true },
			// Internal rewrite targets must never be indexed or canonical — send
			// direct hits to the public URL (query string is carried over).
			{ source: "/_listing/:category", destination: "/:category", permanent: true },
			{ source: "/_search", destination: "/", permanent: true },
		];

		// Canonical origin (scheme + www/apex) from the configured public URL —
		// host-agnostic: whichever of `www.` / apex the env names wins, the
		// other 308s to it. Skipped for localhost / http origins (dev) and when
		// `CANONICAL_HOST_REDIRECT=off` (e.g. multi-domain setups). Trailing
		// slashes are already 308'd by Next (`trailingSlash: false`); uppercase
		// catalog URLs are folded in the category / PDP routes.
		const configuredOrigin = process.env.STOREFRONT_BASE_URL?.trim() || process.env.NEXT_PUBLIC_STOREFRONT_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim() || "";
		let canonical: URL | null = null;
		try {
			canonical = configuredOrigin ? new URL(configuredOrigin) : null;
		} catch {
			canonical = null;
		}
		const isLocalHost = (host: string) => host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.") || host === "[::1]";
		if (canonical && canonical.protocol === "https:" && !isLocalHost(canonical.hostname) && process.env.CANONICAL_HOST_REDIRECT !== "off") {
			const host = canonical.hostname;
			const alternateHost = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
			rules.unshift(
				{ source: "/:path*", has: [{ type: "host", value: alternateHost }], destination: `${canonical.origin}/:path*`, permanent: true },
				// Plain-HTTP requests behind a TLS-terminating proxy (Vercel already upgrades; this covers self-hosting).
				{ source: "/:path*", has: [{ type: "header", key: "x-forwarded-proto", value: "http" }], destination: `${canonical.origin}/:path*`, permanent: true },
			);
		}
		return rules;
	},
	async rewrites() {
		return {
			// `/` is a static (ISR) redirect to the first active category; search
			// queries go to the dynamic `/_search` route. URL stays `/?q=…`.
			beforeFiles: [
				{ source: "/", has: [{ type: "query", key: "q" }], destination: "/_search" },
				{ source: "/", has: [{ type: "query", key: "query" }], destination: "/_search" },
			],
			// After static pages (`/about`, `/deals`, …) but before the dynamic
			// `[category]` route. Document requests only (`rsc` header missing).
			afterFiles: LISTING_DOCUMENT_FILTER_KEYS.map((key) => ({
				source: "/:category",
				has: [{ type: "query" as const, key }],
				missing: [{ type: "header" as const, key: "rsc" }],
				destination: "/_listing/:category",
			})),
			fallback: [],
		};
	},
};

/**
 * `ANALYZE=true npm run build` opens a treemap of every client and server
 * bundle. Critical for catching regressions like server-only deps
 * (`mongoose`, `pino`) accidentally leaking into a client chunk via a
 * bad import path. Inert in normal builds — zero perf impact.
 */
const withAnalyzer = withBundleAnalyzer({
	enabled: process.env.ANALYZE === "true",
});

export default withAnalyzer(nextConfig);
