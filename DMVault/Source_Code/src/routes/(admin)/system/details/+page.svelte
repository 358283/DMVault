<script lang="ts">
	import type { PageProps } from './$types';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate, goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import * as Tabs from '$lib/shadcn/components/ui/tabs';
	import { IconArrowLeft, IconPencil } from '@tabler/icons-svelte';
	import CompanyIdentityCard from '$lib/features/settings/components/CompanyIdentityCard.svelte';
	import BirCredentialsCard from '$lib/features/settings/components/BirCredentialsCard.svelte';
	import InvoicePreviewPane from '$lib/features/settings/components/InvoicePreviewPane.svelte';
	import SettingsEditDock from '$lib/features/settings/components/SettingsEditDock.svelte';
	import SettingsHistoryTimeline from '$lib/features/settings/components/SettingsHistoryTimeline.svelte';
	import SettingsDiscardDialog from '$lib/features/settings/components/SettingsDiscardDialog.svelte';
	import { buildSettingsTimeline } from '$lib/features/settings/helpers';
	import { SettingsPageState } from './page.svelte';

	let { data }: PageProps = $props();

	// The settings row is stable for the lifetime of this page, capture once.
	const pageState = new SettingsPageState(untrack(() => data.settings));
	const timeline = $derived(buildSettingsTimeline(data.settings, data.history));

	// ─── Dirty-state navigation guards ───────────────────────────────────────
	let pendingUrl = $state<string | null>(null);

	beforeNavigate((navigation) => {
		if (!pageState.editing || !pageState.dirty || pageState.saving) return;
		navigation.cancel();
		pendingUrl = navigation.to?.url.pathname ?? null;
		pageState.discardOpen = true;
	});

	$effect(() => {
		const handler = (event: BeforeUnloadEvent) => {
			if (pageState.editing && pageState.dirty) event.preventDefault();
		};
		window.addEventListener('beforeunload', handler);
		return () => window.removeEventListener('beforeunload', handler);
	});

	function confirmDiscard(): void {
		pageState.discardOpen = false;
		pageState.cancelEdit();
		if (pendingUrl) goto(pendingUrl);
		pendingUrl = null;
	}
</script>

<div class="mx-auto w-full max-w-7xl space-y-6">
	<!-- Header -->
	<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex items-center gap-3">
			<Button variant="outline" size="icon" href="/invoices" aria-label="Back to invoices">
				<IconArrowLeft class="size-4" />
			</Button>
			<div>
				<h1 class="text-lg font-semibold">Company Details</h1>
				<p class="text-sm text-muted-foreground">
					BIR registration & invoice credentials shown on official receipts
				</p>
			</div>
		</div>
		{#if data.canEdit}
			{#if pageState.editing}
				<Badge
					variant="outline"
					class="gap-1.5 border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-amber-600 dark:text-amber-400"
				>
					<IconPencil class="size-3.5" />
					Currently Editing
				</Badge>
			{:else}
				<Button variant="outline" size="sm" class="gap-2" onclick={() => pageState.startEdit()}>
					<IconPencil class="size-4" />
					Edit Details
				</Button>
			{/if}
		{/if}
	</div>

	<Tabs.Root bind:value={pageState.tab}>
		<Tabs.List>
			<Tabs.Trigger value="details">Company Details</Tabs.Trigger>
			<Tabs.Trigger value="history">Audit & Change History</Tabs.Trigger>
		</Tabs.List>

		<Tabs.Content value="details" class="mt-6">
			<form
				method="POST"
				action="?/updateSettings"
				use:enhance={() => {
					pageState.saving = true;
					return async ({ result, update }) => {
						pageState.saving = false;
						if (result.type === 'success') {
							const unchanged = (result.data as { unchanged?: boolean } | undefined)?.unchanged;
							toast.success(unchanged ? 'No changes to save.' : 'Company details updated.', {
								description: unchanged ? undefined : 'New values now appear on all future invoices.'
							});
							pageState.markSaved();
							await update();
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to save company details.'
							);
						}
					};
				}}
			>
				<div class="flex flex-col gap-6 xl:flex-row xl:items-start">
					<!-- Left: editable detail cards -->
					<div class="min-w-0 flex-1 space-y-6">
						<CompanyIdentityCard
							editing={pageState.editing}
							bind:companyName={pageState.form.company_name}
							bind:registeredAddress={pageState.form.registered_address}
							bind:tin={pageState.form.tin}
							bind:vatStatus={pageState.form.vat_status}
							bind:contactInfo={pageState.form.contact_info}
						/>
						<BirCredentialsCard
							editing={pageState.editing}
							bind:printerName={pageState.form.printer_name}
							bind:printerTin={pageState.form.printer_tin}
							bind:atpNumber={pageState.form.atp_number}
							bind:atpDateIssued={pageState.form.atp_date_issued}
						/>
					</div>

					<!-- Right: sticky live preview -->
					<div class="w-full shrink-0 xl:w-96">
						<div class="sticky top-22">
							<InvoicePreviewPane
								values={pageState.form}
								dirty={pageState.editing && pageState.dirty}
							/>
						</div>
					</div>
				</div>

				{#if pageState.editing}
					<SettingsEditDock
						saving={pageState.saving}
						canSave={pageState.canSave}
						onCancel={() => pageState.cancelEdit()}
					/>
				{/if}
			</form>
		</Tabs.Content>

		<Tabs.Content value="history" class="mt-6">
			<SettingsHistoryTimeline {timeline} />
		</Tabs.Content>
	</Tabs.Root>
</div>

<SettingsDiscardDialog
	bind:open={pageState.discardOpen}
	onConfirm={confirmDiscard}
	onCancel={() => {
		pageState.discardOpen = false;
		pendingUrl = null;
	}}
/>
