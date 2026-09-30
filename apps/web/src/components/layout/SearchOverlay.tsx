"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useIsHydrated } from "@store/ui";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowLeft, Search, X } from "lucide-react";
import { classNames, type Product } from "@store/shared";

import { useNavigationTransition } from "@/lib/navigation/navigationProgress";
import { usePresence } from "@/components/shared/motion/usePresence";
import { useFocusTrap } from "@/lib/a11y/useFocusTrap";
import { Input } from "@/components/ui/Input";

import { NoResults, SearchEmptyState, SearchHit, SearchSkeleton, toSearchResult, type SearchResult } from "./searchOverlayParts";

interface SearchOverlayProps {
	isOpen: boolean;
	onClose: () => void;
}

/* 350 ms / 2 chars: on slow 4G each keystroke-triggered request costs more
   than the latency it saves, so wait for a typing pause. */
const DEBOUNCE_MS = 350;
const MIN_QUERY_LEN = 2;
const AUTOFOCUS_DELAY_MS = 60;
const SEARCH_RESULTS_LIMIT = 10;
/** Recently updated products shown in the empty search state. */
const RECENT_PRODUCTS_LIMIT = 6;
/** Matches the `sheet-fade-out` exit duration in globals.css. */
const SEARCH_EXIT_MS = 200;

const RECENT_SEARCHES_KEY = "storefront-recent-searches";
const MAX_RECENT_SEARCHES = 5;

function readRecentSearches(): string[] {
	if (typeof window === "undefined") {
		return [];
	}
	try {
		const stored = window.localStorage.getItem(RECENT_SEARCHES_KEY);
		return stored ? JSON.parse(stored).slice(0, MAX_RECENT_SEARCHES) : [];
	} catch {
		return [];
	}
}

export function SearchOverlay({ isOpen, onClose }: SearchOverlayProps) {
	const { isMounted, status } = usePresence(isOpen, SEARCH_EXIT_MS);
	const isClosing = status === "closing";
	const overlayRef = useRef<HTMLDivElement | null>(null);
	useFocusTrap(overlayRef, isOpen);
	const [query, setQuery] = useState("");
	const [results, setResults] = useState<SearchResult[]>([]);
	const [isLoading, setIsLoading] = useState(false);
	const [hints, setHints] = useState<string[]>([]);
	const [recentSearches, setRecentSearches] = useState<string[]>(() => (isOpen ? readRecentSearches() : []));
	const [recentProducts, setRecentProducts] = useState<SearchResult[]>([]);
	const isHydrated = useIsHydrated();
	/** Keyboard-highlighted option (combobox `aria-activedescendant`). */
	const [activeIndex, setActiveIndex] = useState(-1);
	const inputRef = useRef<HTMLInputElement | null>(null);
	const listboxId = useId();
	const optionId = (index: number) => `${listboxId}-option-${index}`;
	const router = useRouter();
	const { startNavigation } = useNavigationTransition();
	const [wasOpen, setWasOpen] = useState(isOpen);
	/** Last `/api/search` request failed (not "no matches") — show a retry. */
	const [searchFailed, setSearchFailed] = useState(false);
	const [searchRetryToken, setSearchRetryToken] = useState(0);

	/** New result set → nothing highlighted. */
	function showResultSet(next: SearchResult[], failed = false) {
		setResults(next);
		setActiveIndex(-1);
		setSearchFailed(failed);
	}

	// Reset the overlay's transient state when the parent closes us so the next
	// open starts blank (adjust-state-on-prop-change, no effect round-trip).
	if (wasOpen !== isOpen) {
		setWasOpen(isOpen);
		if (isOpen) {
			setRecentSearches((current) => {
				const stored = readRecentSearches();
				return stored.length ? stored : current;
			});
		} else {
			setQuery("");
			showResultSet([]);
			setIsLoading(false);
			setHints([]);
			setRecentProducts([]);
		}
	}

	function updateQuery(next: string) {
		setQuery(next);
		if (next.trim().length < MIN_QUERY_LEN) {
			// Query too short — clear stale matches so the dropdown doesn't keep
			// showing the previous answer mid-typing.
			showResultSet([]);
			setIsLoading(false);
		}
	}

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";

		const focusTimer = window.setTimeout(() => {
			inputRef.current?.focus();
		}, AUTOFOCUS_DELAY_MS);

		function handleKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") {
				onClose();
			}
		}
		document.addEventListener("keydown", handleKeyDown);

		return () => {
			document.body.style.overflow = previousOverflow;
			document.removeEventListener("keydown", handleKeyDown);
			window.clearTimeout(focusTimer);
		};
	}, [isOpen, onClose]);

	// Fetch a fresh set of hint chips each time the overlay opens. Best-effort:
	// on failure the empty state simply renders without chips. The
	// server-side mix is randomized, so every open gets a different blend
	// of categories / top sellers / bottom sellers.
	useEffect(() => {
		if (!isOpen) {
			return;
		}
		const controller = new AbortController();
		fetch("/api/search/hints", { signal: controller.signal })
			.then((response) => (response.ok ? response.json() : { hints: [] }))
			.then((data: { hints?: string[] }) => {
				setHints(Array.isArray(data.hints) ? data.hints : []);
			})
			.catch((error) => {
				if (!(error instanceof DOMException) || error.name !== "AbortError") {
					setHints([]);
				}
			});
		return () => controller.abort();
	}, [isOpen]);

	// Recently updated products — fills the empty search state when the query is
	// blank. Best-effort: on failure that section is just omitted.
	useEffect(() => {
		if (!isOpen) {
			return;
		}
		const controller = new AbortController();
		fetch(`/api/products?limit=${RECENT_PRODUCTS_LIMIT}&sort=recently-updated`, { signal: controller.signal })
			.then((response) => (response.ok ? response.json() : { products: [] }))
			.then((data: { products?: Product[] }) => {
				setRecentProducts((data.products ?? []).map(toSearchResult));
			})
			.catch((error) => {
				if (!(error instanceof DOMException) || error.name !== "AbortError") {
					setRecentProducts([]);
				}
			});
		return () => controller.abort();
	}, [isOpen]);

	// Debounced fetch against /api/search.
	useEffect(() => {
		const trimmed = query.trim();
		if (trimmed.length < MIN_QUERY_LEN) {
			// `updateQuery` already cleared stale matches for short queries.
			return;
		}
		const controller = new AbortController();
		const timer = window.setTimeout(async () => {
			setIsLoading(true);
			try {
				const response = await fetch(`/api/search?query=${encodeURIComponent(trimmed)}&limit=${SEARCH_RESULTS_LIMIT}`, { signal: controller.signal });
				if (!response.ok) {
					showResultSet([], true);
					return;
				}
				const data = (await response.json()) as { results: SearchResult[] };
				showResultSet(data.results ?? []);
			} catch (error) {
				if (!(error instanceof DOMException) || error.name !== "AbortError") {
					showResultSet([], true);
				}
			} finally {
				setIsLoading(false);
			}
		}, DEBOUNCE_MS);

		return () => {
			controller.abort();
			window.clearTimeout(timer);
		};
	}, [query, searchRetryToken]);

	function submitSearch(value: string) {
		const trimmed = value.trim();
		if (!trimmed) {
			return;
		}

		try {
			const stored = window.localStorage.getItem(RECENT_SEARCHES_KEY);
			const recent = stored ? JSON.parse(stored) : [];
			const updated = [trimmed, ...recent.filter((q: string) => q.toLowerCase() !== trimmed.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
			window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
		} catch {
			// ignore
		}

		onClose();
		const url = `/?q=${encodeURIComponent(trimmed)}`;
		startNavigation(() => router.push(url));
	}

	if (!isMounted || !isHydrated) {
		return null;
	}

	const showResults = query.trim().length >= MIN_QUERY_LEN && results.length > 0;

	function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
		if (!showResults) {
			return;
		}
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setActiveIndex((current) => (current + 1) % results.length);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			setActiveIndex((current) => (current <= 0 ? results.length - 1 : current - 1));
		} else if (event.key === "Enter" && activeIndex >= 0) {
			event.preventDefault();
			document.getElementById(optionId(activeIndex))?.click();
		}
	}

	const overlayElement = (
		<div
			ref={overlayRef}
			role="dialog"
			aria-modal="true"
			aria-label="Search"
			className={classNames("fixed inset-0 z-[var(--z-modal)] flex flex-col bg-[var(--color-canvas)] outline-none", isClosing ? "animate-sheet-fade-out" : "animate-sheet-fade")}
		>
			<div
				className="safe-top sticky top-0 z-10 flex items-center gap-2 border-b border-[var(--color-ink-100)] bg-[var(--color-canvas)] px-2 py-2 md:mx-auto md:w-full md:max-w-5xl md:px-4 md:py-3"
				style={{ "--safe-top-base": "0.5rem" } as CSSProperties}
			>
				<button
					type="button"
					onClick={onClose}
					aria-label="Close search"
					className="tap focus-ring grid size-11 shrink-0 place-items-center rounded-full text-[var(--color-ink-700)] transition-colors hover:bg-[var(--color-canvas-deep)] active:bg-[var(--color-surface-muted)]"
				>
					<ArrowLeft size={20} />
				</button>
				<form
					className="relative flex-1"
					onSubmit={(event) => {
						event.preventDefault();
						submitSearch(query);
					}}
				>
					<Input
						ref={inputRef}
						type="search"
						value={query}
						onChange={(event) => updateQuery(event.target.value)}
						onKeyDown={handleInputKeyDown}
						placeholder="Search products, brands, categories…"
						aria-label="Search products"
						role="combobox"
						aria-autocomplete="list"
						aria-expanded={showResults}
						aria-controls={listboxId}
						aria-activedescendant={showResults && activeIndex >= 0 ? optionId(activeIndex) : undefined}
						enterKeyHint="search"
						autoComplete="off"
						spellCheck={false}
						icon={<Search size={16} />}
						variant="search"
						inputSize="md"
						rounded="full"
						isLoading={isLoading}
					/>
					{query && (
						<button
							type="button"
							aria-label="Clear search"
							onClick={() => {
								updateQuery("");
								inputRef.current?.focus();
							}}
							className="tap focus-ring absolute right-0.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-[var(--color-ink-500)] active:bg-[var(--color-surface-muted)]"
						>
							<X size={16} aria-hidden />
						</button>
					)}
				</form>
			</div>

			{/* Announce result counts once a search settles (not per keystroke). */}
			<p role="status" className="sr-only">
				{query.trim().length >= MIN_QUERY_LEN && !isLoading
					? results.length > 0
						? `${results.length} ${results.length === 1 ? "result" : "results"} available`
						: "No results"
					: ""}
			</p>

			<div className="flex-1 overflow-y-auto px-4 py-4 md:mx-auto md:w-full md:max-w-5xl">
				{query.trim().length < MIN_QUERY_LEN ? (
					<SearchEmptyState hints={hints} recentSearches={recentSearches} recentProducts={recentProducts} onPick={(value) => submitSearch(value)} onNavigate={onClose} />
				) : isLoading && results.length === 0 ? (
					<SearchSkeleton />
				) : results.length === 0 ? (
					<NoResults query={query.trim()} onSearchAll={() => submitSearch(query)} onRetry={searchFailed ? () => setSearchRetryToken((token) => token + 1) : undefined} />
				) : (
					<div key={query} className="space-y-1.5">
						<ul id={listboxId} role="listbox" aria-label="Search suggestions" className="sheet-stagger space-y-1.5">
							{results.map((result, index) => (
								<SearchHit key={result.id} result={result} onNavigate={onClose} optionId={optionId(index)} isActive={index === activeIndex} />
							))}
						</ul>
						<div className="pt-2">
							<button
								type="button"
								onClick={() => submitSearch(query)}
								className="block w-full rounded-[var(--radius-md)] bg-[var(--color-canvas-deep)] px-3 py-2.5 text-center text-[13px] font-semibold text-[var(--color-accent-800)] active:bg-[var(--color-surface-muted)]"
							>
								See all results for &ldquo;{query.trim()}&rdquo;
							</button>
						</div>
					</div>
				)}
			</div>
		</div>
	);

	return createPortal(overlayElement, document.body);
}
