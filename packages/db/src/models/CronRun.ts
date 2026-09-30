import mongoose, { Schema, type Model } from "mongoose";

/**
 * One row per scheduled-job run (`/api/cron/*`), written by the storefront's
 * `withCronRun` wrapper. The daily health digest flags jobs whose last
 * successful run is older than 26h. Rows expire after 30 days.
 */
export interface CronRunAttributes {
	job: string;
	startedAt: Date;
	finishedAt?: Date;
	ok: boolean;
	durationMs?: number;
	error?: string;
	expiresAt: Date;
}

const JOB_MAX_LENGTH = 60;
const ERROR_MAX_LENGTH = 300;

const cronRunSchema = new Schema<CronRunAttributes>(
	{
		job: { type: String, required: true, trim: true, maxlength: JOB_MAX_LENGTH },
		startedAt: { type: Date, required: true },
		finishedAt: { type: Date },
		ok: { type: Boolean, required: true, default: false },
		durationMs: { type: Number, min: 0 },
		error: { type: String, trim: true, maxlength: ERROR_MAX_LENGTH },
		expiresAt: { type: Date, required: true },
	},
	{ timestamps: false, versionKey: false },
);

cronRunSchema.index({ job: 1, startedAt: -1 });
cronRunSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CronRun: Model<CronRunAttributes> = (mongoose.models.CronRun as Model<CronRunAttributes>) ?? mongoose.model<CronRunAttributes>("CronRun", cronRunSchema);
