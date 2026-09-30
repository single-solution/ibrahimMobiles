export type AnalyticsPeriod = "24h" | "7d" | "30d" | "90d";

export interface AnalyticsEventItem {
	id: string;
	timestamp: string;
	timeAgo: string;
	eventType: "page_view" | "web_vital" | "custom" | "search" | "error_404";
	path: string;
	title: string;
	referrer: string;
	sessionId: string;
	visitorId: string;
	device: "mobile" | "desktop" | "tablet";
	browser: string;
	os: string;
	country: string;
	city?: string;
	durationMs: number;
	vitalMetric?: "LCP" | "CLS" | "INP" | "FCP" | "TTFB";
	vitalValue?: number;
	vitalRating?: "good" | "needs-improvement" | "poor";
	eventName?: string;
	eventData?: Record<string, unknown>;
}

export interface SearchTermSummary {
	query: string;
	count: number;
	hasResults: boolean;
	lastSearched: string;
}

export interface CityTrafficSummary {
	city: string;
	count: number;
	percentage: number;
}

export interface ProductMerchSummary {
	path: string;
	title: string;
	views: number;
	orders: number;
	conversionRate: number;
	status: "hot" | "needs_attention" | "standard";
}

export interface BrokenLinkSummary {
	path: string;
	referrer: string;
	hits: number;
	lastSeen: string;
}

export interface AnalyticsSummary {
	period: AnalyticsPeriod;
	liveVisitors: number;
	totalPageViews: number;
	pageViewsChange: number;
	uniqueVisitors: number;
	uniqueVisitorsChange: number;
	totalSessions: number;
	avgDurationSeconds: number;
	bounceRate: number;
	topPages: Array<{ path: string; title: string; views: number; avgDuration: number; bounceRate: number }>;
	topReferrers: Array<{ referrer: string; count: number; percentage: number }>;
	devices: Array<{ device: string; count: number; percentage: number }>;
	browsers: Array<{ browser: string; count: number; percentage: number }>;
	operatingSystems: Array<{ os: string; count: number; percentage: number }>;
	cities: CityTrafficSummary[];
	topSearches: SearchTermSummary[];
	productMerch: ProductMerchSummary[];
	brokenLinks: BrokenLinkSummary[];
	timeline: Array<{ label: string; views: number; sessions: number }>;
	recentEvents: AnalyticsEventItem[];
}

export interface WebVitalMetricSummary {
	metric: "LCP" | "CLS" | "INP" | "FCP" | "TTFB";
	p75: number;
	unit: "ms" | "s" | "score";
	rating: "good" | "needs-improvement" | "poor";
	goodPercent: number;
	needsImprovementPercent: number;
	poorPercent: number;
	goodCount: number;
	needsImprovementCount: number;
	poorCount: number;
	totalSamples: number;
	targetThreshold: string;
	description: string;
	recommendation: string;
}

export interface SpeedInsightsSummary {
	overallScore: number;
	rating: "good" | "needs-improvement" | "poor";
	metrics: Record<"LCP" | "CLS" | "INP" | "FCP" | "TTFB", WebVitalMetricSummary>;
	slowestPages: Array<{ path: string; avgLcp: number; avgCls: number; samples: number }>;
}

export interface FunnelStage {
	name: string;
	count: number;
	conversionRate: number;
	dropoffRate: number;
	description: string;
}

export interface FunnelSummary {
	stages: FunnelStage[];
	overallConversionRate: number;
	totalStorefrontVisitors: number;
	totalOrders: number;
}
