import { jsonLdGraph, serializeJsonLd, siteGraphNodes, type JsonLdNode } from "@store/shared";

import { getSiteIdentity } from "@/lib/seo/siteIdentity";

/**
 * One `<script type="application/ld+json">` holding a single `@graph`.
 *
 * Every page passes its own nodes (WebPage, BreadcrumbList, ProductGroup,
 * ItemList, FAQPage …); the site-wide Organization / LocalBusiness /
 * WebSite nodes are prepended here so page nodes can reference them by
 * `@id` (`{site}/#organization`, `{site}/#website`). Scripts render no box,
 * so there is no layout shift.
 */
export async function PageJsonLd({ nodes }: { nodes: ReadonlyArray<JsonLdNode | null | undefined | false> }) {
	let siteNodes: JsonLdNode[] = [];
	try {
		siteNodes = siteGraphNodes(await getSiteIdentity());
	} catch {
		// Build / cold Mongo must not fail prerender — page nodes still ship.
	}
	const graph = jsonLdGraph([...siteNodes, ...nodes]);
	if ((graph["@graph"] as unknown[]).length === 0) {
		return null;
	}
	return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(graph) }} />;
}
