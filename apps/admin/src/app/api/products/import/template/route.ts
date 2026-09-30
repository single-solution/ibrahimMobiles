/** GET /api/products/import/template — header-only CSV for the variant bulk update. */
import { requireSession } from "@/lib/api/requireSession";
import { csvDownloadResponse } from "@/lib/csv/csvResponse";
import { variantImportTemplate } from "@/lib/products/variantImport";

export const dynamic = "force-dynamic";

export async function GET() {
	const { response } = await requireSession("product_update");
	if (response) {
		return response;
	}
	return csvDownloadResponse("variant-update-template.csv", variantImportTemplate());
}
