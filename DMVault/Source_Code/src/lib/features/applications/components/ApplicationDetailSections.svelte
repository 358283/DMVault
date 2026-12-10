<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import * as Select from '$lib/shadcn/components/ui/select';
	import * as Tooltip from '$lib/shadcn/components/ui/tooltip';
	import { IconExternalLink } from '@tabler/icons-svelte';
	import { formatDate } from '$lib/utils/formatter';
	import { guardInventorListInput } from '$lib/utils/input-guards';
	import StatusBadge from './StatusBadge.svelte';
	import DeadlineBadge from './DeadlineBadge.svelte';
	import CopyButton from '$lib/shared/components/CopyButton.svelte';
	import EditDatePicker from './EditDatePicker.svelte';
	import type { ApplicationEditData, IpApplication, LookupEntry } from '../types';

	interface Props {
		app: IpApplication;
		isEditing: boolean;
		inventionTypes: LookupEntry[];
		protectionStatuses: LookupEntry[];
		officeActions: LookupEntry[];
		teamRoles: string[];
		/** Only System Admins may move an application across teams (RLS WITH CHECK). */
		canReassignTeam: boolean;
		editData: ApplicationEditData;
	}

	let {
		app,
		isEditing,
		inventionTypes,
		protectionStatuses,
		officeActions,
		teamRoles,
		canReassignTeam,
		editData = $bindable()
	}: Props = $props();

	const inventionLabel = $derived(
		inventionTypes.find((type) => type.id === editData.type_of_invention_id)?.name ?? 'Select type…'
	);
	const protectionLabel = $derived(
		editData.pre_protection_status_id == null
			? 'None'
			: (protectionStatuses.find((status) => status.id === editData.pre_protection_status_id)
					?.name ?? 'Select status…')
	);
	const officeActionLabel = $derived(
		editData.type_of_office_action_id == null
			? 'None'
			: (officeActions.find((action) => action.id === editData.type_of_office_action_id)?.name ??
					'Select action…')
	);
	const teamLabel = $derived(editData.team_assigned ?? 'None');
</script>

<div class="flex flex-col gap-8">
	<!-- Invention Section -->
	<section>
		<h3 class="mb-4 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
			Invention
		</h3>
		<dl class="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
			<div class="sm:col-span-2">
				<dt class="mb-1 text-xs text-muted-foreground">Title of Invention</dt>
				{#if isEditing}
					<Input bind:value={editData.title_of_invention} maxlength={500} class="text-sm" />
				{:else}
					<dd class="font-medium">{app.title_of_invention}</dd>
				{/if}
			</div>
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Application Number</dt>
				{#if isEditing}
					<Input
						bind:value={editData.application_number}
						placeholder="Enter application number"
						maxlength={100}
						class="font-mono text-sm"
					/>
				{:else}
					<dd class="font-medium">
						{#if app.application_number}
							<span class="inline-flex items-center gap-1.5">
								<Badge variant="outline" class="font-mono text-xs">{app.application_number}</Badge>
								<CopyButton value={app.application_number} label="Application number" />
							</span>
						{:else}
							<Tooltip.Root>
								<Tooltip.Trigger>
									{#snippet child({ props })}
										<span
											{...props}
											class="cursor-help text-muted-foreground italic underline decoration-muted-foreground/50 decoration-dotted"
										>
											Not assigned
										</span>
									{/snippet}
								</Tooltip.Trigger>
								<Tooltip.Content
									side="bottom"
									class="border bg-popover p-2 text-xs text-popover-foreground shadow-md"
								>
									<p>Check the IPOPHL for application update</p>
								</Tooltip.Content>
							</Tooltip.Root>
						{/if}
					</dd>
				{/if}
			</div>
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Status</dt>
				<dd>
					<StatusBadge status={app.status} />
				</dd>
			</div>

			<!-- Type of Invention -->
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Type of Invention</dt>
				{#if isEditing}
					<Select.Root
						type="single"
						value={editData.type_of_invention_id != null
							? String(editData.type_of_invention_id)
							: ''}
						onValueChange={(value: string) => {
							editData.type_of_invention_id = Number(value) || null;
						}}
					>
						<Select.Trigger class="w-full">{inventionLabel}</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each inventionTypes as type (type.id)}
									<Select.Item value={String(type.id)} label={type.name} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				{:else}
					<dd class="font-medium">{app.type_of_invention?.name ?? 'N/A'}</dd>
				{/if}
			</div>

			<!-- Pre-Protection Status -->
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Pre-Protection Status</dt>
				{#if isEditing}
					<Select.Root
						type="single"
						value={editData.pre_protection_status_id != null
							? String(editData.pre_protection_status_id)
							: 'none'}
						onValueChange={(value: string) => {
							editData.pre_protection_status_id = value === 'none' ? null : Number(value);
						}}
					>
						<Select.Trigger class="w-full">{protectionLabel}</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="none" label="None" />
								{#each protectionStatuses as status (status.id)}
									<Select.Item value={String(status.id)} label={status.name} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				{:else}
					<dd class="font-medium">{app.pre_protection_status?.name ?? 'N/A'}</dd>
				{/if}
			</div>

			<!-- Office Action -->
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Office Action</dt>
				{#if isEditing}
					<Select.Root
						type="single"
						value={editData.type_of_office_action_id != null
							? String(editData.type_of_office_action_id)
							: 'none'}
						onValueChange={(value: string) => {
							editData.type_of_office_action_id = value === 'none' ? null : Number(value);
						}}
					>
						<Select.Trigger class="w-full">{officeActionLabel}</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="none" label="None" />
								{#each officeActions as action (action.id)}
									<Select.Item value={String(action.id)} label={action.name} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				{:else}
					<dd class="font-medium">{app.type_of_office_action?.name ?? 'N/A'}</dd>
				{/if}
			</div>

			<!-- Team Assigned -->
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Team Assigned</dt>
				{#if isEditing}
					<Select.Root
						type="single"
						value={editData.team_assigned ?? 'none'}
						onValueChange={(value: string) => {
							editData.team_assigned = value === 'none' ? null : value;
						}}
						disabled={!canReassignTeam}
					>
						<Select.Trigger class="w-full">{teamLabel}</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="none" label="None" />
								{#each teamRoles as team (team)}
									<Select.Item value={team} label={team} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
					{#if !canReassignTeam}
						<p class="mt-1 text-xs text-muted-foreground">Only System Admins can reassign teams.</p>
					{/if}
				{:else}
					<dd class="font-medium">{app.team_assigned ?? 'N/A'}</dd>
				{/if}
			</div>

			<div class="sm:col-span-2">
				<dt class="mb-1 text-xs text-muted-foreground">Inventor(s)</dt>
				{#if isEditing}
					<Input
						value={editData.inventor_names}
						oninput={(e) => (editData.inventor_names = guardInventorListInput(e))}
						placeholder="Comma-separated names"
						maxlength={2000}
						class="text-sm"
					/>
				{:else}
					<dd class="font-medium">
						{#if app.inventor_names.length > 0}
							{app.inventor_names.join(', ')}
						{:else}
							N/A
						{/if}
					</dd>
				{/if}
			</div>
		</dl>
	</section>

	<Separator />

	<!-- Client Section -->
	<section>
		<h3 class="mb-4 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
			Client Information
		</h3>
		<dl class="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Name</dt>
				<dd class="font-medium">
					{app.client_profiles?.first_name ?? 'N/A'}
					{app.client_profiles?.last_name ?? ''}
				</dd>
			</div>
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Email</dt>
				<dd class="font-medium">
					{#if app.client_profiles?.email}
						<span class="inline-flex items-center gap-1.5">
							{app.client_profiles.email}
							<CopyButton value={app.client_profiles.email} label="Client email" />
						</span>
					{:else}
						N/A
					{/if}
				</dd>
			</div>
			<div class="sm:col-span-2">
				<dt class="mb-1 text-xs text-muted-foreground">Contact Details</dt>
				{#if isEditing}
					<Input
						bind:value={editData.contact_details}
						placeholder="Comma-separated contact details"
						maxlength={2000}
						class="text-sm"
					/>
				{:else}
					<dd class="font-medium">
						{#if app.contact_details.length > 0}
							<span class="inline-flex flex-wrap items-center gap-1.5">
								{app.contact_details.join(', ')}
								<CopyButton value={app.contact_details.join(', ')} label="Contact details" />
							</span>
						{:else}
							N/A
						{/if}
					</dd>
				{/if}
			</div>
		</dl>
	</section>

	<Separator />

	<!-- Dates & Deadlines -->
	<section>
		<h3 class="mb-4 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
			Dates & Deadlines
		</h3>
		<dl class="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Filing Date</dt>
				{#if isEditing}
					<EditDatePicker bind:value={editData.filling_date} />
				{:else}
					<dd class="font-medium">{formatDate(app.filling_date)}</dd>
				{/if}
			</div>
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Deadline</dt>
				{#if isEditing}
					<EditDatePicker bind:value={editData.deadline} />
				{:else}
					<dd class="flex flex-wrap items-center gap-2 font-medium">
						{formatDate(app.deadline)}
						<DeadlineBadge deadline={app.deadline} status={app.status} />
					</dd>
				{/if}
			</div>
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Mailing Date</dt>
				{#if isEditing}
					<EditDatePicker bind:value={editData.mailing_date} />
				{:else}
					<dd class="font-medium">{formatDate(app.mailing_date)}</dd>
				{/if}
			</div>
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">Publication Date</dt>
				{#if isEditing}
					<EditDatePicker bind:value={editData.publication_date} />
				{:else}
					<dd class="font-medium">{formatDate(app.publication_date)}</dd>
				{/if}
			</div>
		</dl>
	</section>

	<Separator />

	<!-- Additional Info -->
	<section>
		<h3 class="mb-4 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
			Additional Information
		</h3>
		<dl class="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">IPOPHL Reference Link</dt>
				{#if isEditing}
					<Input
						bind:value={editData.ipophil_link}
						placeholder="https://ipophil.gov.ph/..."
						maxlength={2000}
						class="font-mono text-sm"
					/>
				{:else}
					<dd class="font-medium">
						{#if app.ipophil_link}
							<span class="inline-flex items-center gap-1.5">
								<a
									href={app.ipophil_link}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-1 font-medium text-primary hover:underline"
								>
									Open IPOPHL Link
									<IconExternalLink class="size-3.5" />
								</a>
								<CopyButton value={app.ipophil_link} label="IPOPHL link" />
							</span>
						{:else}
							<span class="text-muted-foreground italic">N/A</span>
						{/if}
					</dd>
				{/if}
			</div>
			<div>
				<dt class="mb-1 text-xs text-muted-foreground">IPOPHL Fees</dt>
				{#if isEditing}
					<Input
						type="number"
						min="0"
						step="0.01"
						value={editData.fees ?? ''}
						oninput={(event) => {
							const raw = event.currentTarget.value;
							editData.fees = raw === '' ? null : Number(raw);
						}}
						class="text-sm"
					/>
				{:else}
					<dd class="font-medium">
						{app.fees != null ? `₱${app.fees.toLocaleString()}` : 'N/A'}
					</dd>
				{/if}
			</div>
			<div class="sm:col-span-2">
				<dt class="mb-1 text-xs text-muted-foreground">Remarks</dt>
				{#if isEditing}
					<Textarea bind:value={editData.remarks} rows={3} maxlength={5000} class="text-sm" />
				{:else}
					<dd class="font-medium whitespace-pre-wrap">{app.remarks ?? 'N/A'}</dd>
				{/if}
			</div>
		</dl>
	</section>
</div>
