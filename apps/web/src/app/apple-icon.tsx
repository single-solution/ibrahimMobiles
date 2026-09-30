/**
 * Apple touch icon (180×180 PNG). iOS ignores SVG touch icons, so this is
 * rendered with `next/og` from the same "IM" monogram as `app/icon.svg`.
 * Hex literals mirror globals.css: #00272c → --color-ink-900,
 * #e1ff51 → --color-accent-500.
 */
import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
	return new ImageResponse(
		<div
			style={{
				width: "100%",
				height: "100%",
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				background: "#00272c",
				color: "#e1ff51",
				fontSize: 84,
				fontWeight: 700,
				letterSpacing: -2,
			}}
		>
			IM
		</div>,
		size,
	);
}
