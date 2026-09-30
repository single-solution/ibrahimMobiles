import mongoose, { Schema, type Model } from "mongoose";

/**
 * Roles available in the admin console. Permissions per role are
 * resolved in `apps/admin/src/lib/permissions.ts`.
 */
export const USER_ROLES = ["owner", "business_manager", "product_manager", "marketing_manager", "support_staff"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface UserAttributes {
	email: string;
	passwordHash: string;
	name: string;
	phoneNumber?: string;
	role: UserRole;
	isActive: boolean;
	isSuperAdmin: boolean;
	lastLoginAt?: Date;
	passwordChangedAt?: Date;
	resetPasswordToken?: string;
	resetPasswordExpiresAt?: Date;
	/** TOTP two-factor sign-in (admin account settings). */
	twoFactorEnabled?: boolean;
	twoFactorEnabledAt?: Date;
	/** Encrypted (`enc:v2:…`, settingsCrypto) base32 TOTP secret. */
	twoFactorSecret?: string;
	/** Encrypted secret awaiting its first verified code (enrolment in progress). */
	twoFactorPendingSecret?: string;
	/** Highest TOTP time step accepted — blocks code replay within the window. */
	twoFactorLastUsedStep?: number;
	/** SHA-256 hashes of unused one-time recovery codes. */
	twoFactorRecoveryCodeHashes?: string[];
	/**
	 * Per-admin "seen up to" watermarks for the sidebar unseen counts —
	 * counts are `placedAt/createdAt/lastMessageAt > watermark` (indexed),
	 * replacing `$ne seenByAdminIds` scans.
	 */
	lastSeenOrdersAt?: Date;
	lastSeenCustomersAt?: Date;
	lastSeenInquiriesAt?: Date;
}

const USER_NAME_MAX_LENGTH = 200;
const USER_PHONE_MAX_LENGTH = 32;

const userSchema = new Schema<UserAttributes>(
	{
		email: {
			type: String,
			required: true,
			unique: true,
			lowercase: true,
			trim: true,
		},
		passwordHash: {
			type: String,
			required: true,
			select: false,
		},
		name: {
			type: String,
			required: true,
			trim: true,
			maxlength: USER_NAME_MAX_LENGTH,
		},
		phoneNumber: {
			type: String,
			trim: true,
			maxlength: USER_PHONE_MAX_LENGTH,
		},
		role: {
			type: String,
			enum: USER_ROLES,
			required: true,
			default: "support_staff",
		},
		isActive: {
			type: Boolean,
			required: true,
			default: true,
		},
		isSuperAdmin: {
			type: Boolean,
			required: true,
			default: false,
		},
		lastLoginAt: { type: Date },
		passwordChangedAt: { type: Date },
		resetPasswordToken: { type: String, select: false },
		resetPasswordExpiresAt: { type: Date },
		twoFactorEnabled: { type: Boolean, default: false },
		twoFactorEnabledAt: { type: Date },
		twoFactorSecret: { type: String, select: false },
		twoFactorPendingSecret: { type: String, select: false },
		twoFactorLastUsedStep: { type: Number, select: false },
		twoFactorRecoveryCodeHashes: { type: [String], select: false, default: undefined },
		lastSeenOrdersAt: { type: Date },
		lastSeenCustomersAt: { type: Date },
		lastSeenInquiriesAt: { type: Date },
	},
	{ timestamps: true },
);

export const User: Model<UserAttributes> = (mongoose.models.User as Model<UserAttributes>) ?? mongoose.model<UserAttributes>("User", userSchema);
