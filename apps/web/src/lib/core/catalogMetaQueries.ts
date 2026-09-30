/**
 * Storefront taxonomy / SEO-surface queries — categories, grades, attributes,
 * glossary entries and sitemap rows.
 */

import { Attribute as AttributeModel, Category as CategoryModel, Grade as GradeModel, SeoSurface as SeoSurfaceModel, connectDB } from "@store/db";
import {
	asString,
	logger,
	normalizeIconName,
	normalizeStructuredContent,
	resolveEffectiveIntentSurfaceCopy,
	slugify,
	type AttributeDescriptor,
	type GradeDescriptor,
	type IconName,
	type IntentSurfaceKey,
	type SeoMeta,
	type StructuredContent,
} from "@store/shared";

import { attachBulletIconNodes, toAttribute, toGrade, type AttributeLean, type GradeLean } from "@/lib/core/serializers";
import { resolveIconNode } from "@/lib/icons/iconNode";
import type { IconNode } from "@/lib/icons/types";

/**
 * DB-backed category shape exposed to the storefront. Drives the
 * homepage category tiles, the top nav, and the `/shop/[category]`
 * landing pages.
 */
export interface CategoryMeta {
	slug: string;
	label: string;
	description: string;
	icon: IconName;
	/** Pre-resolved lucide geometry so the client renders icons with no registry. */
	iconNode: IconNode;
	isActive: boolean;
	sortOrder: number;
	/** Optional structured copy (summary + icon-tagged bullets). */
	content?: StructuredContent;
	/** Admin SEO overrides (title / description / canonical / FAQs / noindex). */
	seo?: SeoMeta;
}

function resolveCategorySlug(category: { slug?: string; label?: string }): string | null {
	const slug = category.slug?.trim();
	if (slug) {
		return slug;
	}
	const fallback = slugify(category.label ?? "", 64);
	return fallback || null;
}

export async function getCategories(): Promise<CategoryMeta[]> {
	try {
		await connectDB();
		const categories = await CategoryModel.find().sort({ sortOrder: 1, label: 1, _id: 1 }).lean();
		if (categories.length === 0) {
			logger.warn("getCategories: no categories in DB; storefront may render empty");
		}
		return categories.flatMap((category) => {
			const slug = resolveCategorySlug(category);
			if (!slug) {
				return [];
			}
			const content = normalizeStructuredContent(category?.content, category?.description);
			const icon = normalizeIconName(category?.icon);
			return {
				slug,
				label: category?.label ?? "",
				description: category?.description ?? "",
				icon,
				iconNode: resolveIconNode(icon),
				isActive: category?.isActive ?? false,
				sortOrder: category?.sortOrder ?? 0,
				content: attachBulletIconNodes(content),
				seo: (category as { seo?: SeoMeta }).seo ?? undefined,
			};
		});
	} catch (error) {
		logger.error({ error }, "getCategories failed, returning empty list");
		return [];
	}
}

/**
 * DB-backed grade descriptors — drives the grade chip on every
 * `ProductCard`, the filter sidebar's "Grade" block, and the variant
 * selector's grade hint. Admin grade edits appear on the storefront within
 * the cache TTL.
 */
export async function getGrades(): Promise<GradeDescriptor[]> {
	await connectDB();
	const grades = await GradeModel.find({ isActive: true }).sort({ categorySlug: 1, label: 1, _id: 1 }).lean<GradeLean[]>();
	if (grades.length === 0) {
		logger.warn("getGrades: no grades in DB; storefront grade UI will render empty");
	}
	return grades.map(toGrade);
}

export async function getAttributes(): Promise<AttributeDescriptor[]> {
	await connectDB();
	const attributes = await AttributeModel.find().sort({ categorySlug: 1, label: 1, _id: 1 }).lean<AttributeLean[]>();
	return attributes.map(toAttribute);
}

/** Resolve a URL category segment (the category `slug`) to a category. */
export async function getCategoryMetaBySlug(slug: string): Promise<CategoryMeta | null> {
	await connectDB();
	const category = await CategoryModel.findOne({ slug, isActive: true }).lean();
	if (!category) {
		return null;
	}
	const resolvedSlug = resolveCategorySlug(category);
	if (!resolvedSlug) {
		return null;
	}
	const content = normalizeStructuredContent(category?.content, category?.description);
	const icon = normalizeIconName(category?.icon);
	return {
		slug: resolvedSlug,
		label: category?.label ?? "",
		description: category?.description ?? "",
		icon,
		iconNode: resolveIconNode(icon),
		isActive: category?.isActive ?? false,
		sortOrder: category?.sortOrder ?? 0,
		content: attachBulletIconNodes(content),
		seo: (category as { seo?: SeoMeta }).seo ?? undefined,
	};
}

/** Internal sanity check the homepage uses to know when DB is empty. */
export interface GlossaryGradeEntry {
	categorySlug: string;
	categoryLabel: string;
	slug: string;
	label: string;
	notes: string;
	color: string;
	video?: string;
	content?: StructuredContent;
	seo?: SeoMeta;
	updatedAt?: Date;
}

export interface GlossaryAttributeEntry {
	categorySlug: string;
	categoryLabel: string;
	slug: string;
	label: string;
	unit?: string;
	options: AttributeDescriptor["options"];
	seo?: SeoMeta;
	updatedAt?: Date;
}

export async function getGradeGlossaryEntry(categorySlug: string, gradeSlug: string): Promise<GlossaryGradeEntry | null> {
	await connectDB();
	const [grade, category] = await Promise.all([
		GradeModel.findOne({ categorySlug, slug: gradeSlug, isActive: true }).lean<GradeLean>(),
		CategoryModel.findOne({ slug: categorySlug, isActive: true }).select({ label: 1 }).lean<{ label: string }>(),
	]);
	if (!grade || !category) {
		return null;
	}
	const content = normalizeStructuredContent(grade.content, grade.notes);
	return {
		categorySlug,
		categoryLabel: category.label,
		slug: asString(grade.slug),
		label: asString(grade.label),
		notes: asString(grade.notes),
		color: asString(grade.color),
		video: grade.video || undefined,
		content: attachBulletIconNodes(content),
		seo: grade.seo,
		updatedAt: grade.updatedAt,
	};
}

export async function getAttributeGlossaryEntry(categorySlug: string, attributeSlug: string): Promise<GlossaryAttributeEntry | null> {
	await connectDB();
	const [attribute, category] = await Promise.all([
		AttributeModel.findOne({ categorySlug, slug: attributeSlug, isActive: true }).lean<AttributeLean>(),
		CategoryModel.findOne({ slug: categorySlug, isActive: true }).select({ label: 1 }).lean<{ label: string }>(),
	]);
	if (!attribute || !category) {
		return null;
	}
	return {
		categorySlug,
		categoryLabel: category.label,
		slug: asString(attribute.slug),
		label: asString(attribute.label),
		unit: asString(attribute.unit) || undefined,
		options: toAttribute(attribute).options,
		seo: attribute.seo,
		updatedAt: attribute.updatedAt,
	};
}

export async function getSitemapGrades(): Promise<Array<{ categorySlug: string; slug: string; updatedAt?: Date }>> {
	await connectDB();
	return GradeModel.find({ isActive: true })
		.select({ categorySlug: 1, slug: 1, updatedAt: 1 })
		.sort({ categorySlug: 1, slug: 1, _id: 1 })
		.lean<Array<{ categorySlug: string; slug: string; updatedAt?: Date }>>();
}

export async function getSitemapAttributes(): Promise<Array<{ categorySlug: string; slug: string; updatedAt?: Date }>> {
	await connectDB();
	return AttributeModel.find({ isActive: true })
		.select({ categorySlug: 1, slug: 1, updatedAt: 1 })
		.sort({ categorySlug: 1, slug: 1, _id: 1 })
		.lean<Array<{ categorySlug: string; slug: string; updatedAt?: Date }>>();
}

export interface PublicSeoSurface {
	key: IntentSurfaceKey;
	title: string;
	description: string;
	headline: string;
	intro: string;
	canonicalQuery: string;
	isIndexable: boolean;
	productCount: number;
	inStockVariantCount: number;
}

export async function getSeoSurface(key: IntentSurfaceKey): Promise<PublicSeoSurface | null> {
	await connectDB();
	const doc = await SeoSurfaceModel.findOne({
		categorySlug: key.categorySlug,
		brandSlug: key.brandSlug,
		gradeSlug: key.gradeSlug,
	}).lean();
	if (!doc) {
		return null;
	}
	const effective = resolveEffectiveIntentSurfaceCopy({
		title: asString(doc.title),
		description: asString(doc.description),
		headline: asString(doc.headline),
		intro: asString(doc.intro),
		titleOverride: doc.titleOverride,
		descriptionOverride: doc.descriptionOverride,
		headlineOverride: doc.headlineOverride,
		introOverride: doc.introOverride,
	});
	return {
		key,
		title: effective.title,
		description: effective.description,
		headline: effective.headline,
		intro: effective.intro,
		canonicalQuery: asString(doc.canonicalQuery),
		isIndexable: doc.isIndexable === true,
		productCount: doc.productCount ?? 0,
		inStockVariantCount: doc.inStockVariantCount ?? 0,
	};
}
