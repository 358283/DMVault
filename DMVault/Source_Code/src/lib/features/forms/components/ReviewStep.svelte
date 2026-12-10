<script lang="ts">
	import type { FormsPageState } from '../../../../routes/(admin)/new-filing/page.svelte';
	import type { ClientProfile } from '$lib/features/clients/types';
	import type { LookupEntry } from '$lib/features/applications/types';
	import { STEP_LABELS } from '../types';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { cn } from '$lib/shadcn/utils';
	import { formatBytes } from '$lib/utils/formatter';
	import {
		IconAlertCircle,
		IconAlertTriangle,
		IconArrowRight,
		IconCircleCheck,
		IconFileDescription,
		IconLock
	} from '@tabler/icons-svelte';

	interface Props {
		form: FormsPageState;
		clients: ClientProfile[];
		inventionTypes: LookupEntry[];
		teamRoles: string[];
		/** Caller's own role - non-admins may only assign their own team (RLS WITH CHECK). */
		viewerRole: string;
		showErrors: boolean;
	}

	let { form, clients, inventionTypes, teamRoles, viewerRole, showErrors }: Props = $props();

	const isAdmin = $derived(viewerRole === 'System Admin');
	const selectableTeams = $derived(
		isAdmin ? teamRoles : teamRoles.filter((role) => role === viewerRole)
	);

	const selectedClient = $derived(
		form.client.clientId ? clients.find((c) => c.client_id === form.client.clientId) : undefined
	);

	const clientDisplayName = $derived.by(() => {
		if (selectedClient) {
			const name = [selectedClient.first_name, selectedClient.middle_name, selectedClient.last_name]
				.filter((p): p is string => Boolean(p && p.trim()))
				.join(' ');
			if (!selectedClient.is_individual && selectedClient.company_name?.trim()) {
				return selectedClient.company_name.trim();
			}
			return name || 'Unnamed Client';
		}
		const c = form.client;
		if (c.isIndividual === false && c.companyName.trim()) return c.companyName.trim();
		return [c.firstName, c.middleName, c.lastName].filter((p) => p.trim()).join(' ') || 'N/A';
	});

	const inventionTypeName = $derived(
		inventionTypes.find((t) => t.id === form.application.typeOfInventionId)?.name ?? 'N/A'
	);

	const teamInvalid = $derived(
		showErrors && form.currentIssues.some((issue) => issue.fieldId === 'team-assigned-picker')
	);

	const contactPerson = $derived(
		[form.client.firstName, form.client.middleName, form.client.lastName]
			.filter((p) => p.trim())
			.join(' ')
	);
</script>

<div class="space-y-6">
	<!-- ─── Team assignment ─── -->
	<section id="team-assigned-picker" class="scroll-mt-24 space-y-3">
		<div>
			<h3 class="text-sm font-semibold text-foreground">
				Assign a Team <span class="text-destructive">*</span>
			</h3>
			<p class="text-xs text-muted-foreground">
				The assigned team is notified and receives file access.
			</p>
		</div>

		{#if !isAdmin && selectableTeams.length === 0}
			<div
				class="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
			>
				<IconAlertTriangle class="mt-0.5 size-4 shrink-0" />
				<p>
					Your role ({viewerRole}) cannot be assigned applications. Ask a System Admin to submit
					this intake or assign you to a team role.
				</p>
			</div>
		{:else}
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
				{#each teamRoles as team (team)}
					{@const selectable = selectableTeams.includes(team)}
					{@const active = form.application.teamAssigned === team}
					<button
						type="button"
						disabled={!selectable}
						onclick={() => {
							if (selectable) form.application.teamAssigned = team;
						}}
						class={cn(
							'flex items-center gap-3 rounded-lg border px-4 py-3 text-sm font-medium transition-all',
							active
								? 'border-primary bg-primary/10 text-primary ring-1 ring-primary/40'
								: selectable
									? 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground'
									: 'cursor-not-allowed border-border/60 text-muted-foreground/50'
						)}
					>
						{#if selectable}
							<span
								class={cn(
									'flex size-4 shrink-0 items-center justify-center rounded-full border-2',
									active ? 'border-primary bg-primary' : 'border-muted-foreground/40'
								)}
							>
								{#if active}
									<span class="block size-1.5 rounded-full bg-primary-foreground"></span>
								{/if}
							</span>
						{:else}
							<IconLock class="size-3.5 shrink-0" />
						{/if}
						{team}
					</button>
				{/each}
			</div>
			{#if !isAdmin}
				<p class="text-xs text-muted-foreground">
					You can only assign applications to your own team. A System Admin can assign any team.
				</p>
			{/if}
			{#if teamInvalid}
				<p class="text-xs text-destructive">Please select a team to assign.</p>
			{/if}
		{/if}
	</section>

	<Separator />

	<!-- ─── Completion checklist ─── -->
	<section class="space-y-2">
		<h3 class="text-sm font-semibold text-foreground">Completion Checklist</h3>
		<ul class="space-y-1.5">
			{#each STEP_LABELS as label, idx (label)}
				{@const issues = form.stepIssues[idx]}
				<li>
					<button
						type="button"
						onclick={() => form.goToStep(idx)}
						class="group flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent/60"
					>
						{#if issues.length === 0}
							<IconCircleCheck class="size-4 shrink-0 text-primary" />
							<span class="text-sm text-foreground">{label}</span>
							<span class="ml-auto text-xs text-muted-foreground">Complete</span>
						{:else}
							<IconAlertCircle class="size-4 shrink-0 text-destructive" />
							<span class="text-sm text-foreground">{label}</span>
							<span class="ml-auto flex items-center gap-1 text-xs text-destructive">
								{issues.length} issue{issues.length === 1 ? '' : 's'}
								<IconArrowRight class="size-3 transition-transform group-hover:translate-x-0.5" />
							</span>
						{/if}
					</button>
				</li>
			{/each}
		</ul>
	</section>

	<Separator />

	<!-- ─── Client summary ─── -->
	<section class="space-y-3">
		<h3 class="text-sm font-semibold text-foreground">Client Information</h3>
		<dl class="grid grid-cols-1 gap-x-6 gap-y-2 text-sm md:grid-cols-2 lg:grid-cols-3">
			<div>
				<dt class="inline text-muted-foreground">Client:</dt>
				<dd class="ml-1 inline font-medium">{clientDisplayName}</dd>
				{#if form.client.clientId}
					<Badge variant="secondary" class="ml-2">Existing</Badge>
				{:else}
					<Badge variant="outline" class="ml-2">New record</Badge>
				{/if}
			</div>
			<div>
				<dt class="inline text-muted-foreground">Type:</dt>
				<dd class="ml-1 inline font-medium">
					{form.client.isIndividual === null
						? 'N/A'
						: form.client.isIndividual
							? 'Individual'
							: 'Company'}
				</dd>
			</div>
			<div>
				<dt class="inline text-muted-foreground">Email:</dt>
				<dd class="ml-1 inline font-medium">{form.client.email || 'N/A'}</dd>
			</div>
			<div>
				<dt class="inline text-muted-foreground">Mobile:</dt>
				<dd class="ml-1 inline font-medium">{form.client.mobileNumber || 'N/A'}</dd>
			</div>
			<div>
				<dt class="inline text-muted-foreground">Nationality:</dt>
				<dd class="ml-1 inline font-medium">{form.client.nationality || 'N/A'}</dd>
			</div>
			{#if form.client.isIndividual === false && contactPerson}
				<div>
					<dt class="inline text-muted-foreground">Contact Person:</dt>
					<dd class="ml-1 inline font-medium">{contactPerson}</dd>
				</div>
			{/if}
		</dl>
	</section>

	<Separator />

	<!-- ─── Application summary ─── -->
	<section class="space-y-3">
		<h3 class="text-sm font-semibold text-foreground">Application Details</h3>
		<dl class="grid grid-cols-1 gap-x-6 gap-y-2 text-sm md:grid-cols-2 lg:grid-cols-3">
			<div class="md:col-span-2 lg:col-span-3">
				<dt class="inline text-muted-foreground">Title:</dt>
				<dd class="ml-1 inline font-medium">{form.application.titleOfInvention || 'N/A'}</dd>
			</div>
			<div>
				<dt class="inline text-muted-foreground">Type:</dt>
				<dd class="ml-1 inline font-medium">{inventionTypeName}</dd>
			</div>
			<div>
				<dt class="inline text-muted-foreground">Status:</dt>
				<dd class="ml-1 inline font-medium">Client Intake</dd>
			</div>
			{#if form.application.inventorNames.filter((v) => v.trim()).length > 0}
				<div class="md:col-span-2 lg:col-span-3">
					<dt class="inline text-muted-foreground">Inventors:</dt>
					<dd class="ml-1 inline font-medium">
						{form.application.inventorNames.filter((v) => v.trim()).join(', ')}
					</dd>
				</div>
			{/if}
			{#if form.application.contactDetails.filter((v) => v.trim()).length > 0}
				<div class="md:col-span-2 lg:col-span-3">
					<dt class="inline text-muted-foreground">Contact Details:</dt>
					<dd class="ml-1 inline font-medium">
						{form.application.contactDetails.filter((v) => v.trim()).join(', ')}
					</dd>
				</div>
			{/if}
			{#if form.application.remarks.trim()}
				<div class="md:col-span-2 lg:col-span-3">
					<dt class="inline text-muted-foreground">Remarks:</dt>
					<dd class="ml-1 inline font-medium">{form.application.remarks}</dd>
				</div>
			{/if}
		</dl>
	</section>

	<Separator />

	<!-- ─── Documents summary ─── -->
	<section class="space-y-3">
		<h3 class="text-sm font-semibold text-foreground">Documents</h3>
		{#if form.files.length > 0}
			<ul class="space-y-1.5">
				{#each form.files as staged (staged.id)}
					<li class="flex items-center gap-2 text-sm">
						<IconFileDescription class="size-4 shrink-0 text-muted-foreground" />
						<span class="min-w-0 flex-1 truncate">{staged.file.name}</span>
						<span class="shrink-0 text-xs text-muted-foreground"
							>{formatBytes(staged.file.size)}</span
						>
						<Badge variant="secondary" class="shrink-0">{staged.category}</Badge>
					</li>
				{/each}
			</ul>
			<p class="text-xs text-muted-foreground">
				{form.files.length} file{form.files.length === 1 ? '' : 's'} will be encrypted and uploaded after
				the application record is created.
			</p>
		{:else if form.skipFiles}
			<p class="text-sm text-muted-foreground">
				No documents (skipped). You can upload them later from the application page.
			</p>
		{:else}
			<p class="text-sm text-muted-foreground">No documents staged.</p>
		{/if}
	</section>
</div>
