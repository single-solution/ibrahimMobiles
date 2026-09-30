import { Ban, TriangleAlert } from "lucide-react";
import { StatusPill } from "@/components/shared/StatusPill";
import type { AdminCustomerRisk } from "@/types/models";

/** "Blocked" and repeat return-to-origin badges for a customer (order + customer screens). */
export function CustomerRiskBadges({ risk }: { risk?: AdminCustomerRisk }) {
	if (!risk || (!risk.isBlocked && !risk.isRtoFlagged)) {
		return null;
	}
	return (
		<span className="inline-flex flex-wrap items-center gap-1">
			{risk.isBlocked ? (
				<span title={risk.blockedReason ? `Blocked: ${risk.blockedReason}` : "Blocked from ordering"}>
					<StatusPill tone="danger" leadingIcon={<Ban size={11} />}>
						Blocked
					</StatusPill>
				</span>
			) : null}
			{risk.isRtoFlagged ? (
				<span title={`${risk.returnToOriginCount} order(s) returned to origin`}>
					<StatusPill tone="warn" leadingIcon={<TriangleAlert size={11} />}>
						{risk.returnToOriginCount} RTO
					</StatusPill>
				</span>
			) : null}
		</span>
	);
}
