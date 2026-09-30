import type { OfferSchedule } from "@store/shared";
import { TextField } from "@/components/forms/TextField";
import { SelectionToggleCards } from "@/components/forms/SelectionToggleCards";
import { toDateTimeLocalValue } from "./offerRulesHelpers";

interface OfferScheduleSectionProps {
	schedule: OfferSchedule;
	onChangeSchedule: (schedule: OfferSchedule) => void;
}

export function OfferScheduleSection({ schedule, onChangeSchedule }: OfferScheduleSectionProps) {
	const scheduleMode = schedule.daysOfWeek?.length || schedule.startTime ? "recurring" : "once";

	return (
		<section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--color-ink-200)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-sm)] md:p-5">
			<h3 className="text-[14px] font-bold tracking-tight text-[var(--color-ink-900)]">3. Schedule</h3>
			<div className="space-y-4">
				<SelectionToggleCards
					label="Schedule type"
					value={scheduleMode}
					onChange={(mode) => {
						if (mode === "once") {
							onChangeSchedule({
								...schedule,
								daysOfWeek: undefined,
								startTime: undefined,
								endTime: undefined,
							});
							return;
						}
						onChangeSchedule({ ...schedule, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] });
					}}
					options={[
						{
							value: "once",
							title: "One-time",
							description: "Runs between a start and end date.",
						},
						{
							value: "recurring",
							title: "Recurring",
							description: "Repeats on selected days and times.",
						},
					]}
				/>

				{scheduleMode === "once" ? (
					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label="Start Date & Time"
							type="datetime-local"
							value={toDateTimeLocalValue(schedule.startDate)}
							onChange={(e) =>
								onChangeSchedule({
									...schedule,
									startDate: e.target.value ? new Date(e.target.value) : undefined,
								})
							}
						/>
						<TextField
							label="End Date & Time"
							type="datetime-local"
							value={toDateTimeLocalValue(schedule.endDate)}
							onChange={(e) =>
								onChangeSchedule({
									...schedule,
									endDate: e.target.value ? new Date(e.target.value) : undefined,
								})
							}
						/>
					</div>
				) : (
					<div className="space-y-4 rounded-[var(--radius-md)] border border-[var(--color-ink-200)] bg-[var(--color-canvas)] p-4">
						<TextField
							label="Recurring Days of Week"
							value={schedule.daysOfWeek?.join(",") || ""}
							onChange={(e) => {
								const vals = e.target.value
									.split(",")
									.map((str) => parseInt(str.trim(), 10))
									.filter((num) => !isNaN(num) && num >= 0 && num <= 6);
								onChangeSchedule({
									...schedule,
									daysOfWeek: vals.length > 0 ? vals : undefined,
								});
							}}
							hint="0=Sun, 1=Mon...6=Sat. Comma separated."
						/>
						<div className="grid gap-4 sm:grid-cols-2">
							<TextField
								label="Daily Start Time"
								type="time"
								value={schedule.startTime || ""}
								onChange={(e) => onChangeSchedule({ ...schedule, startTime: e.target.value || undefined })}
							/>
							<TextField
								label="Daily End Time"
								type="time"
								value={schedule.endTime || ""}
								onChange={(e) => onChangeSchedule({ ...schedule, endTime: e.target.value || undefined })}
							/>
						</div>
						<div className="grid gap-4 sm:grid-cols-2">
							<TextField
								label="Active From Date (Optional)"
								type="datetime-local"
								value={toDateTimeLocalValue(schedule.startDate)}
								onChange={(e) =>
									onChangeSchedule({
										...schedule,
										startDate: e.target.value ? new Date(e.target.value) : undefined,
									})
								}
							/>
							<TextField
								label="Active Until Date (Optional)"
								type="datetime-local"
								value={toDateTimeLocalValue(schedule.endDate)}
								onChange={(e) =>
									onChangeSchedule({
										...schedule,
										endDate: e.target.value ? new Date(e.target.value) : undefined,
									})
								}
							/>
						</div>
					</div>
				)}
			</div>
		</section>
	);
}
