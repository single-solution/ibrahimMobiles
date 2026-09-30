import mongoose, { Schema, type Model } from "mongoose";

/**
 * Named monotonic counters (e.g. `orderNumber:2026`). Incremented with an
 * atomic `$inc`, so concurrent callers always receive distinct values.
 */
export interface CounterAttributes {
	_id: string;
	seq: number;
}

const counterSchema = new Schema<CounterAttributes>(
	{
		_id: { type: String, required: true },
		seq: { type: Number, required: true, default: 0 },
	},
	{ timestamps: false, versionKey: false },
);

export const Counter: Model<CounterAttributes> = (mongoose.models.Counter as Model<CounterAttributes>) ?? mongoose.model<CounterAttributes>("Counter", counterSchema);
