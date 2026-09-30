import type { Model, PipelineStage, Schema, UpdateQuery } from "mongoose";
import mongoose from "mongoose";

/**
 * Denormalised `Product.minPriceRupees` / `maxPriceRupees` (min / max over
 * *all* variants — same semantics as the old in-memory `$min: "$variants.priceRupees"`),
 * so the storefront price sort is an indexed sort instead of an in-memory
 * `$addFields` over the whole category.
 *
 * Maintained automatically by schema middleware (`applyProductPriceSummaryHooks`):
 *  - `save` / `create` / `insertMany` — computed from the document.
 *  - `updateOne` / `updateMany` / `findOneAndUpdate` (incl. `findByIdAndUpdate`)
 *    whose update touches variant prices or adds / removes / replaces
 *    variants — recomputed with one pipeline update after the write.
 *    Stock-only writes (`$inc variants.$.quantity`, `forceOutOfStock`) do not
 *    change prices and skip the recompute.
 *
 * `bulkWrite` and raw-collection writes bypass middleware — call
 * `recomputeProductPriceSummary(ids)` after them. Existing documents are
 * backfilled by `scripts/backfill-product-price-summary.mjs`.
 */

export interface ProductPriceSummary {
	minPriceRupees?: number;
	maxPriceRupees?: number;
}

export function computeProductPriceSummary(variants: ReadonlyArray<{ priceRupees?: number | null }> | null | undefined): ProductPriceSummary {
	const prices = (variants ?? []).map((variant) => variant.priceRupees).filter((price): price is number => typeof price === "number" && Number.isFinite(price));
	if (prices.length === 0) {
		return {};
	}
	return { minPriceRupees: Math.min(...prices), maxPriceRupees: Math.max(...prices) };
}

const PRICE_AFFECTING_ARRAY_OPERATORS = ["$push", "$pull", "$pullAll", "$addToSet", "$pop"] as const;
const FIELD_OPERATORS = ["$set", "$unset", "$setOnInsert", "$inc", "$mul", "$min", "$max", "$rename"] as const;

function pathAffectsPrices(path: string): boolean {
	if (path === "variants") {
		return true;
	}
	if (!path.startsWith("variants.")) {
		return false;
	}
	const segments = path.split(".");
	const leaf = segments[segments.length - 1];
	// `variants.$` / `variants.2` / `variants.$[x]` replaces a whole variant.
	if (segments.length === 2) {
		return true;
	}
	return leaf === "priceRupees";
}

/** Whether a Mongo update document can change any variant price or the variant set. */
export function updateTouchesVariantPrices(update: UpdateQuery<unknown> | PipelineStage[] | null | undefined): boolean {
	if (!update) {
		return false;
	}
	if (Array.isArray(update)) {
		// Pipeline updates: only our own recompute uses them on products; treat any
		// pipeline that mentions variants as price-affecting, but not the recompute itself.
		return update.some((stage) => JSON.stringify(stage).includes("variants") && !JSON.stringify(stage).includes("minPriceRupees"));
	}
	const record = update as Record<string, unknown>;
	for (const operator of PRICE_AFFECTING_ARRAY_OPERATORS) {
		const operand = record[operator];
		if (operand && typeof operand === "object" && Object.keys(operand).some((path) => path === "variants")) {
			return true;
		}
	}
	for (const operator of FIELD_OPERATORS) {
		const operand = record[operator];
		if (operand && typeof operand === "object" && Object.keys(operand).some(pathAffectsPrices)) {
			return true;
		}
	}
	// Top-level (non-operator) keys = implicit `$set` / replacement.
	return Object.keys(record).some((key) => !key.startsWith("$") && pathAffectsPrices(key));
}

/** Aggregation-pipeline update that recomputes the summary from the stored variants. */
export const PRODUCT_PRICE_SUMMARY_PIPELINE: PipelineStage[] = [
	{
		$set: {
			minPriceRupees: { $min: "$variants.priceRupees" },
			maxPriceRupees: { $max: "$variants.priceRupees" },
		},
	},
];

type ProductIdLike = mongoose.Types.ObjectId | string;

/** Recompute the price summary for the given products (use after bulkWrite / raw writes). */
export async function recomputeProductPriceSummary(ids: readonly ProductIdLike[], options: { session?: mongoose.ClientSession | null } = {}): Promise<void> {
	if (ids.length === 0) {
		return;
	}
	const ProductModel = mongoose.models.Product as Model<unknown> | undefined;
	if (!ProductModel) {
		return;
	}
	await ProductModel.updateMany({ _id: { $in: [...ids] } }, PRODUCT_PRICE_SUMMARY_PIPELINE as never, { session: options.session ?? undefined, updatePipeline: true });
}

interface PriceSummaryQueryState {
	$productPriceSummaryIds?: mongoose.Types.ObjectId[];
}

interface VariantHolder {
	variants?: Array<{ priceRupees?: number | null }>;
	minPriceRupees?: number;
	maxPriceRupees?: number;
	isNew?: boolean;
	isModified?: (path: string) => boolean;
	set?: (path: string, value: unknown) => void;
}

function assignSummary(target: VariantHolder): void {
	const summary = computeProductPriceSummary(target.variants);
	if (typeof target.set === "function") {
		target.set("minPriceRupees", summary.minPriceRupees);
		target.set("maxPriceRupees", summary.maxPriceRupees);
		return;
	}
	target.minPriceRupees = summary.minPriceRupees;
	target.maxPriceRupees = summary.maxPriceRupees;
}

/** Register the maintenance middleware on the Product schema. */
export function applyProductPriceSummaryHooks(schema: Schema): void {
	schema.pre("save", function productPriceSummarySave() {
		const doc = this as unknown as VariantHolder;
		if (doc.isNew || doc.isModified?.("variants")) {
			assignSummary(doc);
		}
	});

	schema.pre("insertMany", function productPriceSummaryInsertMany(_next: unknown, docs: unknown) {
		const list = Array.isArray(docs) ? docs : [docs];
		for (const doc of list) {
			if (doc && typeof doc === "object") {
				assignSummary(doc as VariantHolder);
			}
		}
	});

	for (const operation of ["updateOne", "updateMany", "findOneAndUpdate"] as const) {
		schema.pre(operation, async function productPriceSummaryPreUpdate() {
			if (!updateTouchesVariantPrices(this.getUpdate() as UpdateQuery<unknown>)) {
				return;
			}
			const session = this.getOptions().session ?? undefined;
			const ids = (await this.model
				.find(this.getFilter())
				.select({ _id: 1 })
				.session(session ?? null)
				.lean()) as Array<{ _id: mongoose.Types.ObjectId }>;
			(this as unknown as PriceSummaryQueryState).$productPriceSummaryIds = ids.map((row) => row._id);
		});
		schema.post(operation, async function productPriceSummaryPostUpdate() {
			const ids = (this as unknown as PriceSummaryQueryState).$productPriceSummaryIds;
			if (!ids || ids.length === 0) {
				return;
			}
			const session = this.getOptions().session ?? undefined;
			await this.model.updateMany({ _id: { $in: ids } }, PRODUCT_PRICE_SUMMARY_PIPELINE as never, { session, updatePipeline: true });
		});
	}
}
