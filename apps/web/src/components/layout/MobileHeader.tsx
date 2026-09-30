"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { BrandLockup } from "@/components/layout/BrandLockup";
import { classNames } from "@store/shared";
import { useShopHref } from "@/lib/core/storefrontReferenceContext";
import { MOBILE_MEDIA_QUERY, useBreakpointActive } from "@/components/layout/useBreakpointActive";
import { useStoreSettings } from "@store/ui";

interface MobileHeaderProps {
	onOpenSearch: () => void;
}

export function MobileHeader({ onOpenSearch }: MobileHeaderProps) {
	const [isScrolled, setIsScrolled] = useState(false);
	const { siteName, brandLogoLight, brandLogoDark } = useStoreSettings();
	const catalogHomeHref = useShopHref();

	// Mirror the desktop header's frosted-on-scroll behaviour so the
	// mobile header dissolves into the hero gradient at the top of the
	// page and only firms up once content scrolls underneath it. Passive
	// listener so the scroll thread stays cheap.
	// `md:hidden`: skip the scroll listener entirely on desktop viewports.
	const isActive = useBreakpointActive(MOBILE_MEDIA_QUERY);
	useEffect(() => {
		if (!isActive) {
			return;
		}
		const handleScroll = () => {
			setIsScrolled(window.scrollY > 4);
		};
		handleScroll();
		window.addEventListener("scroll", handleScroll, { passive: true });
		return () => window.removeEventListener("scroll", handleScroll);
	}, [isActive]);

	return (
		<header
			data-scrolled={isScrolled ? "true" : "false"}
			/* `.scroll-header` (in globals.css) supplies the real
         `backdrop-filter` frosted-glass background. At the top of the
         page the header is near-transparent so the hero gradient shows
         through; on scroll it picks up a stronger tint, ink-100 border
         and shadow. The `border-b` class only declares the side; the
         colour is animated by `.scroll-header[data-scrolled]`. */
			className={classNames("scroll-header sticky top-0 z-[var(--z-sticky)] border-b safe-top md:hidden")}
			style={{ height: "var(--mobile-header-h)" }}
		>
			<div className="flex h-full items-center gap-2 px-3">
				<BrandLockup href={catalogHomeHref} siteName={siteName} logoUrl={brandLogoLight || brandLogoDark} tone="light" size="sm" />

				<button
					type="button"
					onClick={onOpenSearch}
					aria-label="Search products"
					className="tap focus-ring ml-auto inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-[var(--color-ink-800)]"
				>
					<Search size={14} aria-hidden />
					<span>Search</span>
				</button>
			</div>
		</header>
	);
}
