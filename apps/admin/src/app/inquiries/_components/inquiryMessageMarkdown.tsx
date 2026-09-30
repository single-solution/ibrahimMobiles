"use client";

import type { ReactNode } from "react";
import { convertPipeBulletDealsToMarkdownTable, isInternalStorefrontPath } from "@store/shared";

/**
 * Lightweight markdown renderer for inquiry chat bubbles: tables, bullets,
 * `---` dividers, **bold**, and links. Only internal storefront paths become
 * clickable; external links from customers render as inert text.
 */

const MARKDOWN_LINK_PATTERN = /\[([^\]]+)\]\(([^)]+)\)/g;
const BARE_PATH_PATTERN = /(\/(?:[\w-]+(?:\/[\w-]+)?(?:\?[\w%&.=+-]*)?))/g;
const BOLD_PATTERN = /\*\*([^*]+)\*\*/g;
const TABLE_ROW_PATTERN = /^\|.+\|$/;
const BULLET_LINE_PATTERN = /^\s*[-*]\s+(.+)$/;

function parseMarkdownTableRow(line: string): string[] {
	return line
		.trim()
		.replace(/^\|/, "")
		.replace(/\|$/, "")
		.split("|")
		.map((cell) => cell.trim());
}

function isTableSeparatorRow(cells: string[]): boolean {
	return cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s/g, "")));
}

function renderInlineSegments(text: string, keyPrefix: string): ReactNode[] {
	const segments: ReactNode[] = [];
	let tokenKey = 0;
	let cursor = 0;

	while (cursor < text.length) {
		MARKDOWN_LINK_PATTERN.lastIndex = cursor;
		BOLD_PATTERN.lastIndex = cursor;
		BARE_PATH_PATTERN.lastIndex = cursor;

		const markdownMatch = MARKDOWN_LINK_PATTERN.exec(text);
		const boldMatch = BOLD_PATTERN.exec(text);
		const bareMatch = BARE_PATH_PATTERN.exec(text);

		const markdownIndex = markdownMatch?.index ?? Number.POSITIVE_INFINITY;
		const boldIndex = boldMatch?.index ?? Number.POSITIVE_INFINITY;
		const bareIndex = bareMatch?.index ?? Number.POSITIVE_INFINITY;
		const nextIndex = Math.min(markdownIndex, boldIndex, bareIndex);

		if (nextIndex === Number.POSITIVE_INFINITY) {
			if (cursor < text.length) {
				segments.push(text.slice(cursor));
			}
			break;
		}

		if (nextIndex > cursor) {
			segments.push(text.slice(cursor, nextIndex));
		}

		if (nextIndex === markdownIndex && markdownMatch) {
			const linkPath = markdownMatch[2]?.trim() ?? "";
			// Customers can type markdown links — only internal storefront paths
			// become clickable; anything else renders as inert text so staff can
			// see (but not accidentally follow) an external / phishing URL.
			if (!isInternalStorefrontPath(linkPath)) {
				const label = markdownMatch[1] ?? "";
				segments.push(label && label !== linkPath ? `${label} (${linkPath})` : linkPath);
				cursor = nextIndex + markdownMatch[0].length;
				continue;
			}
			segments.push(
				<a
					key={`${keyPrefix}-link-${tokenKey++}`}
					href={linkPath}
					target="_blank"
					rel="noopener noreferrer"
					className="font-medium text-[var(--color-accent-700)] underline underline-offset-2 hover:text-[var(--color-accent-800)]"
				>
					{markdownMatch[1] ?? linkPath}
				</a>,
			);
			cursor = nextIndex + markdownMatch[0].length;
			continue;
		}

		if (nextIndex === boldIndex && boldMatch) {
			segments.push(
				<strong key={`${keyPrefix}-bold-${tokenKey++}`} className="font-semibold text-[var(--color-ink-900)]">
					{boldMatch[1]}
				</strong>,
			);
			cursor = nextIndex + boldMatch[0].length;
			continue;
		}

		if (bareMatch) {
			const rawPath = bareMatch[1] ?? "";
			const cleanPath = rawPath.replace(/[.,;:)]+$/, "");
			if (isInternalStorefrontPath(cleanPath)) {
				segments.push(
					<a
						key={`${keyPrefix}-bare-${tokenKey++}`}
						href={cleanPath}
						target="_blank"
						rel="noopener noreferrer"
						className="font-medium text-[var(--color-accent-700)] underline underline-offset-2 hover:text-[var(--color-accent-800)]"
					>
						{cleanPath}
					</a>,
				);
				cursor = nextIndex + cleanPath.length;
			} else {
				segments.push(rawPath);
				cursor = nextIndex + rawPath.length;
			}
		}
	}

	return segments;
}

function ChatMarkdownTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
	return (
		<div className="my-2 overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-surface)]">
			<table className="w-full min-w-[260px] border-collapse text-left text-xs leading-snug">
				<thead>
					<tr className="border-b border-[var(--color-ink-200)] bg-[var(--color-canvas-deep)]">
						{headers.map((header, index) => (
							<th key={`header-${index}`} className="px-2.5 py-1.5 font-semibold text-[var(--color-ink-800)]">
								{renderInlineSegments(header, `header-${index}`)}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, rowIndex) => (
						<tr key={`row-${rowIndex}`} className="border-b border-[var(--color-ink-100)] last:border-0 even:bg-[var(--color-canvas-deep)]/40">
							{row.map((cell, cellIndex) => (
								<td key={`cell-${rowIndex}-${cellIndex}`} className="px-2.5 py-1.5 align-top text-[var(--color-ink-800)]">
									{renderInlineSegments(cell, `cell-${rowIndex}-${cellIndex}`)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export function renderRichMessageBody(body: string): ReactNode {
	const normalized = convertPipeBulletDealsToMarkdownTable(body.trim());
	const lines = normalized.split(/\r?\n/);
	const elements: ReactNode[] = [];
	let index = 0;
	let blockKey = 0;

	while (index < lines.length) {
		const line = lines[index] ?? "";

		if (TABLE_ROW_PATTERN.test(line.trim())) {
			const tableLines: string[] = [];
			while (index < lines.length && TABLE_ROW_PATTERN.test((lines[index] ?? "").trim())) {
				tableLines.push((lines[index] ?? "").trim());
				index += 1;
			}

			if (tableLines.length >= 2) {
				const headerCells = parseMarkdownTableRow(tableLines[0] ?? "");
				const secondCells = parseMarkdownTableRow(tableLines[1] ?? "");
				const hasDivider = isTableSeparatorRow(secondCells);
				const dataRows = (hasDivider ? tableLines.slice(2) : tableLines.slice(1)).map(parseMarkdownTableRow);

				elements.push(<ChatMarkdownTable key={`table-${blockKey++}`} headers={headerCells} rows={dataRows} />);
				continue;
			}
		}

		if (BULLET_LINE_PATTERN.test(line)) {
			const bulletItems: string[] = [];
			while (index < lines.length && BULLET_LINE_PATTERN.test(lines[index] ?? "")) {
				const match = BULLET_LINE_PATTERN.exec(lines[index] ?? "");
				if (match?.[1]) {
					bulletItems.push(match[1]);
				}
				index += 1;
			}
			elements.push(
				<ul key={`bullets-${blockKey++}`} className="my-1.5 list-disc space-y-1 pl-4 text-xs">
					{bulletItems.map((item, itemIdx) => (
						<li key={`bullet-${itemIdx}`}>{renderInlineSegments(item, `bullet-${itemIdx}`)}</li>
					))}
				</ul>,
			);
			continue;
		}

		if (line.trim() === "---") {
			elements.push(<hr key={`divider-${blockKey++}`} className="my-2 border-[var(--color-ink-200)]" />);
			index += 1;
			continue;
		}

		if (line.trim().length > 0) {
			elements.push(
				<p key={`p-${blockKey++}`} className="leading-relaxed">
					{renderInlineSegments(line, `line-${blockKey}`)}
				</p>,
			);
		}
		index += 1;
	}

	return elements.length > 0 ? elements : body;
}
