/**
 * Logs each seeded admin in once and saves the session for the admin/flow
 * projects (`test.use({ storageState: AUTH_STATE.owner })`).
 */

import { ADMIN_USERS } from "../seed";
import { getDb } from "./db";
import { adminLogin, expect, test as setup } from "./fixtures";
import { ADMIN_URL, AUTH_STATE } from "./env";

const ROLE_LABEL = { owner: "Owner", support: "Support staff" } as const;

for (const role of ["owner", "support"] as const) {
	setup(`admin session: ${role}`, async ({ page }) => {
		await adminLogin(page, role);
		await expect(page).toHaveURL(new RegExp(`^${ADMIN_URL}/?(\\?.*)?$`));
		// The session carries the signed-in user's name and role (header user menu).
		await expect(page.getByRole("banner").getByRole("button", { name: new RegExp(`${ADMIN_USERS[role].name}\\s*${ROLE_LABEL[role]}`) })).toBeVisible();
		// …and the sign-in is in the security audit log under that user.
		const db = await getDb();
		await expect.poll(() => db.collection("activityentries").countDocuments({ action: "login", actorName: ADMIN_USERS[role].name, actorRole: ADMIN_USERS[role].role })).toBeGreaterThan(0);
		await page.context().storageState({ path: AUTH_STATE[role] });
	});
}
