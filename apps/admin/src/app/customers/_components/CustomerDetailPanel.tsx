"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { KeyRound, Phone, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@store/ui";
import { TabList } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch } from "@/lib/api";
import { getInitials } from "@/lib/initials";
import type { AdminActivityEntry, AdminCustomer, AdminCustomerSummary, AdminInquirySummary, AdminLoyaltyAccount, AdminOrderSummary } from "@/types/models";
import { WorkspaceDetailHeader } from "@/components/shared/workspaceUi";
import { CustomerAccessCodeDialog } from "./CustomerAccessCodeDialog";
import { CustomerAddressesSection } from "./CustomerAddressesSection";
import { CustomerErrorBanner, type CustomerDetailTab } from "./customerDetailUi";
import { CustomerActivityTab } from "./CustomerActivityTab";
import { CustomerDetailSkeleton } from "./CustomerDetailSkeleton";
import { CustomerInquiriesTab } from "./CustomerInquiriesTab";
import { CustomerLoyaltyTab } from "./CustomerLoyaltyTab";
import { CustomerOrdersTab } from "./CustomerOrdersTab";
import { CustomerOverviewTab } from "./CustomerOverviewTab";
import { CustomerProfileTab } from "./CustomerProfileTab";
import { CustomerAnonymizeCard } from "./CustomerAnonymizeCard";
import { CustomerOrderingAccessCard } from "./CustomerOrderingAccessCard";
import { CustomerRiskBadges } from "@/components/shared/CustomerRiskBadges";
import { scheduleStateUpdate } from "@store/shared";

interface OrderListResponse {
	items: AdminOrderSummary[];
	total: number;
}

interface InquiryListResponse {
	items: AdminInquirySummary[];
	total: number;
}

interface ActivityListResponse {
	items: AdminActivityEntry[];
	total: number;
}

interface IssuedAccessCode {
	code: string;
	expiresInMinutes: number;
}

export interface CustomerDetailPanelProps {
	customerId: string;
	programmeRupeesPerPoint: number;
	canManage: boolean;
	canIssueCode: boolean;
	canAdjustLoyalty: boolean;
	canViewInquiries: boolean;
	canViewActivity: boolean;
	onBack: () => void;
	onDelete: (summary: AdminCustomerSummary) => void;
	onSaved: () => void;
}

export function CustomerDetailPanel({
	customerId,
	programmeRupeesPerPoint,
	canManage,
	canIssueCode,
	canAdjustLoyalty,
	canViewInquiries,
	canViewActivity,
	onBack,
	onDelete,
	onSaved,
}: CustomerDetailPanelProps) {
	const toast = useToast();
	const [activeTab, setActiveTab] = useState<CustomerDetailTab>("overview");
	const [customer, setCustomer] = useState<AdminCustomer | null>(null);
	const [loyaltyAccount, setLoyaltyAccount] = useState<AdminLoyaltyAccount | null>(null);
	const [orders, setOrders] = useState<AdminOrderSummary[]>([]);
	const [inquiries, setInquiries] = useState<AdminInquirySummary[]>([]);
	const [activity, setActivity] = useState<AdminActivityEntry[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);

	const [name, setName] = useState("");
	const [phoneNumber, setPhoneNumber] = useState("");
	const [city, setCity] = useState("");
	const [isLoyaltyMember, setIsLoyaltyMember] = useState(false);
	const [notes, setNotes] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);
	const [isIssuingCode, setIsIssuingCode] = useState(false);
	const [issuedCode, setIssuedCode] = useState<IssuedAccessCode | null>(null);

	const load = useCallback(async () => {
		setIsLoading(true);
		setLoadError(null);
		try {
			const requests: [
				Promise<AdminCustomer>,
				Promise<{ account: AdminLoyaltyAccount | null }>,
				Promise<OrderListResponse>,
				Promise<InquiryListResponse | null>,
				Promise<ActivityListResponse | null>,
			] = [
				apiFetch<AdminCustomer>(`/api/customers/${customerId}`),
				apiFetch<{ account: AdminLoyaltyAccount | null }>(`/api/customers/${customerId}/loyalty`),
				apiFetch<OrderListResponse>(`/api/orders?customerId=${customerId}&limit=50`),
				canViewInquiries ? apiFetch<InquiryListResponse>(`/api/inquiries?customerId=${customerId}&limit=30`) : Promise.resolve(null),
				canViewActivity ? apiFetch<ActivityListResponse>(`/api/activity?resourceType=customer&resourceId=${customerId}&limit=20`) : Promise.resolve(null),
			];

			const [detail, loyaltyRes, ordersRes, inquiriesRes, activityRes] = await Promise.all(requests);

			setCustomer(detail);
			setLoyaltyAccount(loyaltyRes.account);
			setOrders(ordersRes.items);
			setInquiries(inquiriesRes?.items ?? []);
			setActivity(activityRes?.items ?? []);
			setName(detail.name);
			setPhoneNumber(detail.phoneNumber);
			setCity(detail.city);
			setIsLoyaltyMember(detail.isLoyaltyMember);
			setNotes(detail.notes ?? "");
		} catch (error) {
			setLoadError(error instanceof Error ? error.message : "Failed to load customer");
		} finally {
			setIsLoading(false);
		}
	}, [canViewActivity, canViewInquiries, customerId]);

	useEffect(() => {
		scheduleStateUpdate(() => {
			void load();
		});
	}, [load]);

	async function handleSave(event: FormEvent) {
		event.preventDefault();
		if (!canManage || !customer) return;
		setIsSaving(true);
		setSaveError(null);
		try {
			const updated = await apiFetch<AdminCustomer>(`/api/customers/${customer.id}`, {
				method: "PUT",
				json: {
					name,
					city,
					isLoyaltyMember,
					notes: notes || undefined,
				},
			});
			// PUT responses may omit the risk flags — keep the ones already loaded.
			setCustomer((previous) => ({ ...updated, risk: updated.risk ?? previous?.risk, blockedAt: updated.blockedAt ?? previous?.blockedAt }));
			toast.success("Customer updated");
			onSaved();
		} catch (error) {
			const message = error instanceof ApiError ? error.message : error instanceof Error ? error.message : "Failed to save customer";
			setSaveError(message);
		} finally {
			setIsSaving(false);
		}
	}

	async function handleIssueCode() {
		if (!canIssueCode || !customer || isIssuingCode) return;
		setIsIssuingCode(true);
		try {
			const result = await apiFetch<{ code: string; expiresInMinutes: number }>(`/api/customers/${customer.id}/access-code`, { method: "POST" });
			setIssuedCode({ code: result.code, expiresInMinutes: result.expiresInMinutes });
		} catch (error) {
			toast.danger(error instanceof ApiError ? error.message : error instanceof Error ? error.message : "Failed to issue a sign-in code");
		} finally {
			setIsIssuingCode(false);
		}
	}

	async function copyCustomerId() {
		if (!customer) return;
		try {
			await navigator.clipboard.writeText(customer.id);
			toast.success("Customer ID copied");
		} catch {
			toast.danger("Could not copy ID");
		}
	}

	const tabs = useMemo(() => {
		if (!customer) return [];
		return [
			{ id: "overview" as const, label: "Overview" },
			{ id: "profile" as const, label: "Profile" },
			{
				id: "addresses" as const,
				label: "Addresses",
				count: customer.addresses.length,
			},
			{ id: "orders" as const, label: "Orders", count: orders.length },
			{ id: "loyalty" as const, label: "Loyalty" },
			...(canViewInquiries ? [{ id: "inquiries" as const, label: "Inquiries", count: inquiries.length }] : []),
			...(canViewActivity ? [{ id: "activity" as const, label: "Activity", count: activity.length }] : []),
		];
	}, [activity.length, canViewActivity, canViewInquiries, customer, inquiries.length, orders.length]);

	if (isLoading && !customer) {
		return <CustomerDetailSkeleton />;
	}

	if (loadError || !customer) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
				<CustomerErrorBanner message={loadError ?? "Customer not found"} />
				<div className="flex gap-2">
					<Button variant="secondary" size="sm" leadingIcon={<RefreshCw size={13} />} onClick={() => void load()}>
						Retry
					</Button>
					<Button variant="ghost" size="sm" onClick={onBack}>
						Back to list
					</Button>
				</div>
			</div>
		);
	}

	const summary: AdminCustomerSummary = {
		id: customer.id,
		name: customer.name,
		phoneNumber: customer.phoneNumber,
		city: customer.city,
		isLoyaltyMember: customer.isLoyaltyMember,
		loyaltyBalance: loyaltyAccount?.balance ?? 0,
		loyaltyLifetimeEarned: loyaltyAccount?.lifetimeEarned ?? 0,
		orderCount: customer.orderCount,
		lifetimeSpendRupees: customer.lifetimeSpendRupees,
		lastOrderAt: customer.lastOrderAt,
		createdAt: customer.createdAt,
		updatedAt: customer.updatedAt,
	};

	const deleteBlocked = customer.orderCount > 0;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<WorkspaceDetailHeader
				onBack={onBack}
				backLabel="Back to customers"
				title={
					<span className="flex min-w-0 items-center gap-2">
						<span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--color-canvas-deep)] text-[11px] font-semibold text-[var(--color-ink-700)]">
							{getInitials(customer.name)}
						</span>
						<span className="truncate">{customer.name}</span>
						<CustomerRiskBadges risk={customer.risk} />
					</span>
				}
				subtitle={
					<>
						{customer.city} · {customer.phoneNumber}
					</>
				}
				actions={
					<>
						<Button
							variant="outline"
							size="sm"
							leadingIcon={<Phone size={12} />}
							onClick={() => {
								window.location.href = `tel:${customer.phoneNumber.replace(/\s+/g, "")}`;
							}}
						>
							Call
						</Button>
						{canIssueCode ? (
							<Button
								variant="outline"
								size="sm"
								leadingIcon={<KeyRound size={12} />}
								onClick={() => void handleIssueCode()}
								isLoading={isIssuingCode}
								title="Generate a one-time code the customer can use to sign in"
							>
								Sign-in code
							</Button>
						) : null}
						{canManage ? (
							<Button
								variant="danger"
								size="sm"
								leadingIcon={<Trash2 size={12} />}
								onClick={() => onDelete(summary)}
								disabled={deleteBlocked}
								title={deleteBlocked ? `Cannot delete — ${customer.orderCount} order${customer.orderCount === 1 ? "" : "s"} on record` : undefined}
							>
								Delete
							</Button>
						) : null}
					</>
				}
			/>

			<TabList
				tabs={tabs}
				activeId={activeTab}
				onChange={(id) => setActiveTab(id as CustomerDetailTab)}
				compact
				fillWhenFew={false}
				aria-label="Customer sections"
				className="shrink-0 bg-[var(--color-surface)] px-2"
			/>

			<div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-5">
				{activeTab === "overview" ? (
					<div className="mb-4">
						<CustomerOrderingAccessCard
							customerId={customer.id}
							customerName={customer.name}
							risk={customer.risk}
							blockedAt={customer.blockedAt}
							canManage={canManage}
							onChanged={(risk, blockedAt) => {
								setCustomer((previous) => (previous ? { ...previous, risk, blockedAt } : previous));
								onSaved();
							}}
						/>
					</div>
				) : null}
				{activeTab === "overview" ? (
					<CustomerOverviewTab
						customer={customer}
						loyaltyAccount={loyaltyAccount}
						programmeRupeesPerPoint={programmeRupeesPerPoint}
						orders={orders}
						inquiries={inquiries}
						deleteBlocked={deleteBlocked}
						onCopyId={() => void copyCustomerId()}
						onGoTab={setActiveTab}
					/>
				) : null}

				{activeTab === "profile" ? (
					<CustomerProfileTab
						name={name}
						setName={setName}
						phoneNumber={phoneNumber}
						city={city}
						setCity={setCity}
						isLoyaltyMember={isLoyaltyMember}
						setIsLoyaltyMember={setIsLoyaltyMember}
						notes={notes}
						setNotes={setNotes}
						canManage={canManage}
						isSaving={isSaving}
						saveError={saveError}
						onDismissError={() => setSaveError(null)}
						onSubmit={handleSave}
					/>
				) : null}
				{activeTab === "profile" && canManage ? (
					<div className="mt-4">
						<CustomerAnonymizeCard
							customerId={customer.id}
							anonymizedAt={customer.anonymizedAt}
							onAnonymized={(updated) => {
								setCustomer(updated);
								setName(updated.name);
								setPhoneNumber(updated.phoneNumber);
								setCity(updated.city);
								setNotes(updated.notes ?? "");
								setIsLoyaltyMember(updated.isLoyaltyMember);
								onSaved();
							}}
						/>
					</div>
				) : null}

				{activeTab === "addresses" ? (
					<section className="rounded-[var(--radius-md)] border border-[var(--color-ink-100)] bg-[var(--color-surface)] p-4">
						<CustomerAddressesSection
							key={customer.id}
							customer={customer}
							canManage={canManage}
							onUpdated={(updated) => {
								setCustomer(updated);
								onSaved();
							}}
						/>
					</section>
				) : null}

				{activeTab === "orders" ? <CustomerOrdersTab orders={orders} /> : null}

				{activeTab === "loyalty" ? (
					<CustomerLoyaltyTab
						customerId={customer.id}
						customerName={customer.name}
						programmeRupeesPerPoint={programmeRupeesPerPoint}
						account={loyaltyAccount}
						canAdjust={canAdjustLoyalty}
						onAccountUpdated={(account) => {
							setLoyaltyAccount(account);
							onSaved();
						}}
					/>
				) : null}

				{activeTab === "inquiries" && canViewInquiries ? <CustomerInquiriesTab inquiries={inquiries} phoneNumber={customer.phoneNumber} /> : null}

				{activeTab === "activity" && canViewActivity ? <CustomerActivityTab entries={activity} /> : null}
			</div>

			{issuedCode ? (
				<CustomerAccessCodeDialog
					isOpen
					customerName={customer.name}
					phoneNumber={customer.phoneNumber}
					code={issuedCode.code}
					expiresInMinutes={issuedCode.expiresInMinutes}
					onClose={() => setIssuedCode(null)}
				/>
			) : null}
		</div>
	);
}
