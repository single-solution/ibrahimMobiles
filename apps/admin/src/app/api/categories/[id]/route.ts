import { requireSession } from "@/lib/api/requireSession";
import {
	badRequest,
	conflict,
	isValidationError,
	isValidId,
	noContent,
	normalizeStructuredContent,
	notFound,
	ok,
	parseBody,
	slugify,
	normalizeIconName,
	validateString,
} from "@store/shared";

import { Attribute, Brand, Category, connectDB, Grade, handleMongoError, Product } from "@store/db";

import { bustAdminCaches, STOREFRONT_TAGS } from "@/lib/cached";
import { recordActivity } from "@/lib/services/activityLog";

import { CATEGORY_FIELD_LIMITS } from "@/lib/api/fieldLimits";
import { parseSeoPayload } from "@/lib/api/seoPayload";

import { toCategoryResponse, type CategoryLean } from "@/lib/serializers/category";
import { cascadeCategorySlugChange, categorySlugTaken, slugFromCatalogLabel } from "@/lib/services/catalogSlugSync";
import { recordCategorySlugChange, scheduleIndexNow } from "@/lib/seo/seoUrlHistory";

interface RouteContext {
	params: Promise<{ id: string }>;
}

interface CategoryUpdateInput {
	label?: unknown;
	description?: unknown;
	slug?: unknown;
	icon?: unknown;
	isActive?: unknown;
	requiresSerial?: unknown;
	sortOrder?: unknown;
	content?: unknown;
	seo?: unknown;
}

export async function GET(_request: Request, { params }: RouteContext) {
	const { response } = await requireSession("product_view");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	await connectDB();
	const doc = await Category.findById(id).lean<CategoryLean>();
	if (!doc) {
		return notFound("Category not found");
	}
	return ok(toCategoryResponse(doc));
}

export async function PUT(request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("category_manage");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	const body = await parseBody<CategoryUpdateInput>(request);
	if (body instanceof Response) {
		return body;
	}

	const update: Record<string, unknown> = {};

	if (body.label !== undefined) {
		const result = validateString(body.label, {
			label: "Label",
			max: CATEGORY_FIELD_LIMITS.label,
		});
		if (isValidationError(result)) {
			return badRequest(result.error);
		}
		update.label = result;
	}
	if (body.description !== undefined) {
		const result = validateString(body.description, {
			label: "Description",
			max: CATEGORY_FIELD_LIMITS.description,
		});
		if (isValidationError(result)) {
			return badRequest(result.error);
		}
		update.description = result;
	}
	const explicitSlug = body.slug !== undefined && typeof body.slug === "string" ? body.slug : undefined;

	if (explicitSlug !== undefined) {
		const slug = slugify(explicitSlug);
		if (slug.length === 0) {
			return badRequest("Slug cannot be empty.");
		}
		update.slug = slug;
	} else if (typeof update.label === "string") {
		update.slug = slugFromCatalogLabel(update.label as string, 64);
	}
	if (body.icon !== undefined) {
		update.icon = normalizeIconName(body.icon);
	}
	if (body.isActive !== undefined) {
		update.isActive = Boolean(body.isActive);
	}
	if (typeof body.requiresSerial === "boolean") {
		update.requiresSerial = body.requiresSerial;
	}
	if (typeof body.sortOrder === "number") {
		update.sortOrder = body.sortOrder;
	}
	if (body.content !== undefined) {
		const fallbackSummary = typeof update.description === "string" ? (update.description as string) : typeof body.description === "string" ? body.description : "";
		const content = normalizeStructuredContent(body.content, fallbackSummary);
		update.content = content;
		if (content.summary) {
			update.description = content.summary.slice(0, CATEGORY_FIELD_LIMITS.description);
		}
	}
	if (body.seo !== undefined) {
		const parsed = parseSeoPayload(body.seo);
		if ("response" in parsed) {
			return parsed.response;
		}
		if ("seo" in parsed) {
			update.seo = parsed.seo;
		}
	}

	if (Object.keys(update).length === 0) {
		return badRequest("No fields to update.");
	}

	await connectDB();
	try {
		const current = await Category.findById(id).select("slug").lean<{ slug: string }>();
		if (!current) {
			return notFound("Category not found");
		}

		if (typeof update.slug === "string") {
			if (await categorySlugTaken(update.slug as string, id)) {
				return conflict("A category with this slug already exists.");
			}
		}

		const doc = await Category.findByIdAndUpdate(
			id,
			{ $set: update },
			{
				new: true,
				runValidators: true,
			},
		).lean<CategoryLean>();
		if (!doc) {
			return notFound("Category not found");
		}

		if (typeof update.slug === "string" && update.slug !== current.slug) {
			await cascadeCategorySlugChange(current.slug, update.slug as string);
			// Old `/<oldSlug>` and `/<oldSlug>/<product>` URLs 308 to the new ones.
			await recordCategorySlugChange(id, current.slug, doc.slug);
		}
		scheduleIndexNow(current.slug !== doc.slug ? [`/${doc.slug}`, `/${current.slug}`] : [`/${doc.slug}`]);

		await recordActivity({
			actor,
			action: "updated",
			resourceType: "category",
			resourceId: id,
			resourceLabel: doc.label,
		});
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		return ok(toCategoryResponse(doc));
	} catch (error) {
		return handleMongoError(error);
	}
}

export async function DELETE(_request: Request, { params }: RouteContext) {
	const { actor, response } = await requireSession("category_manage");
	if (response) {
		return response;
	}

	const { id } = await params;
	if (!isValidId(id)) {
		return badRequest("Invalid ID.");
	}

	await connectDB();
	// Look up by slug — that's how every dependent doc references this row.
	const doc = await Category.findById(id).select("slug label").lean<{
		slug: string;
		label: string;
	}>();
	if (!doc) {
		return notFound("Category not found");
	}

	// Block delete when anything still references this category.
	const [productCount, brandCount, gradeCount, attributeCount] = await Promise.all([
		Product.countDocuments({ categorySlug: doc.slug }),
		Brand.countDocuments({ categorySlugs: doc.slug }),
		Grade.countDocuments({ categorySlug: doc.slug }),
		Attribute.countDocuments({ categorySlug: doc.slug }),
	]);

	const total = productCount + brandCount + gradeCount + attributeCount;
	if (total > 0) {
		const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
		const parts = [
			productCount > 0 ? plural(productCount, "product") : null,
			brandCount > 0 ? plural(brandCount, "brand") : null,
			gradeCount > 0 ? plural(gradeCount, "grade") : null,
			attributeCount > 0 ? plural(attributeCount, "attribute") : null,
		].filter(Boolean);
		return conflict(`Cannot delete "${doc.label}" — it is still used by ${parts.join(", ")}. Remove those first or mark the category inactive.`);
	}

	try {
		await Category.deleteOne({ _id: id });
		await recordActivity({
			actor,
			action: "deleted",
			resourceType: "category",
			resourceId: id,
			resourceLabel: doc.label,
		});
		bustAdminCaches([STOREFRONT_TAGS.catalog]);
		return noContent();
	} catch (error) {
		return handleMongoError(error);
	}
}
