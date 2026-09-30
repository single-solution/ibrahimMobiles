/**
 * Public surface of `@store/db`.
 *
 * Apps import everything from this barrel so we can rearrange the internal
 * file layout without breaking consumers. Both the customer-facing storefront
 * and the admin app reach into the same MongoDB cluster through this package
 * — there is no second source of truth.
 */

export { connectDB } from "./connection";
export { handleMongoError, isMongoDuplicateKeyError, isMongoDuplicateKeyErrorOn, isTransactionUnsupportedError } from "./mongoErrors";
export { reserveStock, releaseStock, type StockLine, type StockReservationResult } from "./inventory";
export { nextOrderNumberForYear, createWithUniqueOrderNumber, storeCalendarYear } from "./orderNumber";
export { getStoreSettings, invalidateStoreSettingsCache } from "./storeSettings";
export {
	decryptIntegrationSettingValue,
	encryptIntegrationSettingValue,
	getIntegrationSettings,
	getIntegrationSettingsOrThrow,
	INTEGRATION_SECRET_FIELDS,
	invalidateIntegrationSettingsCache,
	isEncryptedSettingValue,
	loadRawIntegrationSettingsFromDb,
} from "./integrationSettings";
export { resolveInquiryStaffNotifyTargets, type InquiryStaffNotifyTargets } from "./inquiryStaffNotifyTargets";
export {
	appendInquiryMessage,
	appendInquiryMessages,
	countInquiryMessagesByAuthor,
	deleteInquiryMessages,
	inquiryUsesEmbeddedMessages,
	listInquiryMessages,
	listRecentInquiryMessages,
	markAgentMessagesReadByCustomer,
	mergeInquiryMessagesInto,
	migrateEmbeddedInquiryMessages,
	type InquiryMessagePage,
	type InquiryMessageSource,
	type InquirySummaryUpdate,
	type ListInquiryMessagesOptions,
	type MergedInquiryMessagesResult,
	type NewInquiryMessage,
} from "./inquiryMessages";
export { collectStaffEmailRecipients } from "./staffNotifyContacts";
export { fireOrderEventNotifications } from "./orderEventNotifications";
export { enqueueOutboxNotification, processNotificationOutbox, type EnqueueOutboxInput, type ProcessOutboxResult } from "./notificationOutbox";
export { computeOutboxRetryDelayMs, OUTBOX_MAX_ATTEMPTS } from "./outboxBackoff";
export {
	aggregateFacetSurfaceStats,
	aggregateIntentSurfaceComboStats,
	listEligibleFacetSurfaces,
	listEligibleIntentSurfaceCombos,
	type FacetSurfaceKind,
	type FacetSurfaceStatsRow,
} from "./intentSurfaceStats";
export { categoryBrandHasEligibleGradeIntent, listIndexableIntentSurfacesForSitemap, reconcileAllSeoSurfaces, type SeoReconcileResult } from "./seoReconciliation";
export { incrementOfferUsageCounts, decrementOfferUsageCounts, releaseOfferUsageForOrder } from "./offerUsage";
export {
	applyOrderTransition,
	applyOrderDeletionSideEffects,
	releaseReservedInventoryForAllOrders,
	type OrderTransitionActor,
	type OrderTransitionResult,
} from "./orderTransitions";
export {
	computeCodConfirmationExpiresAt,
	computeReservationExpiresAt,
	DEFAULT_ORDER_RESERVATION_HOURS,
	expirePendingPaymentOrders,
	resolveOrderReservationHours,
	type ExpirePendingOrdersResult,
} from "./orderExpiry";
export { expireLoyaltyPoints, type ExpireLoyaltyPointsResult } from "./loyaltyExpiry";
export { claimOrderStatusTransition, type ClaimOrderStatusInput } from "./orderStatusClaim";
export { recordOrderPayment, recordOrderRefund, type MoneyActor, type RecordOrderPaymentInput, type RecordOrderRefundInput, type RecordOrderRefundResult } from "./orderPayments";
export { applyReturnRestockDecisions, notifyCustomerOfReturnStatus, notifyStaffOfReturnRequest } from "./returnRequests";
export { withOptionalTransaction } from "./transactions";
export { recomputeProductRating, type ProductRatingSummary } from "./reviews";
export {
	createStockAlertToken,
	dispatchStockAlertsForProduct,
	dispatchStockAlertsForReleasedStock,
	pendingStockAlertExpiry,
	snapshotVariantCommerce,
	type ReleasedStockLine,
	type StockAlertDispatchResult,
	type VariantCommerceSnapshot,
} from "./stockAlerts";
export { ANONYMIZED_CUSTOMER_NAME, anonymizeCustomer, anonymizedPhonePlaceholder, deleteCustomerOrphans, type AnonymizeCustomerResult } from "./customerPrivacy";
export {
	applyCustomerMerge,
	mergeCustomerFields,
	mergeLoyaltyTotals,
	planCustomerPhoneMerges,
	upsertCustomerByPhone,
	type CustomerMergeGroup,
	type CustomerPhoneMergePlan,
} from "./customerPhoneMerge";
export {
	buildHealthDigest,
	collectHealthDigestData,
	CRON_STALE_AFTER_MS,
	incrementOpsCounter,
	KNOWN_CRON_JOBS,
	OPS_COUNTERS,
	readOpsCounters,
	recordCronRunFinish,
	recordCronRunStart,
	storeDayKey,
	type HealthDigest,
	type HealthDigestData,
} from "./opsHealth";
export { computeProductPriceSummary, recomputeProductPriceSummary, type ProductPriceSummary } from "./productPriceSummary";
export { decryptSecret, encryptSecret, isEncryptedSecret, reencryptSecret, resolveSettingsKeyring, secretNeedsReencryption, type SettingsKeyring } from "./settingsCrypto";
export { clearAdminLoginFailures, getAdminLoginLockoutMs, recordAdminLoginFailure } from "./adminLoginThrottle";
export {
	canSealTotpSecrets,
	getAdminSecurityPolicy,
	isTwoFactorRequiredFor,
	openTotpSecret,
	REQUIRE_2FA_SETTING_KEY,
	sealTotpSecret,
	setRequire2faForRoles,
	type AdminSecurityPolicy,
} from "./adminSecurity";
export { createMongoRateLimitStore, type MongoRateLimitStoreOptions, type RateLimitBucketModel } from "./rateLimitStore";
export { storedImageSchema } from "./schemas/storedImageSchema";
export { seoSchema } from "./schemas/seoSchema";

/**
 * Augment a Mongoose document attributes type with the framework-managed
 * timestamps. Model interfaces never declare `createdAt` / `updatedAt`
 * (timestamps are a Mongoose concern, not an authored-field concern), but
 * consumers that read .lean() documents and want to format timestamps
 * back out can opt in via `WithTimestamps<MyModelAttributes>`.
 */
export type WithTimestamps<TModel> = TModel & { createdAt: Date; updatedAt: Date };

export * from "./models";
