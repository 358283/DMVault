<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import StatusBadge from './StatusBadge.svelte';
	import { getClientName } from '../utils';
	import { formatDate } from '$lib/utils/formatter';
	import { IconMaximize } from '@tabler/icons-svelte';
	import type { IpApplication } from '../types';

	interface Props {
		data: IpApplication | null;
		sheetOpen: boolean;
	}

	let { data, sheetOpen = $bindable(false) }: Props = $props();
</script>

<Sheet.Root bind:open={sheetOpen}>
	<Sheet.Content side="right" class="overflow-y-auto">
		{#if data === null}
			<Sheet.Header>
				<Sheet.Title class="sr-only">Application Details</Sheet.Title>
			</Sheet.Header>
			<div class="flex h-full items-center justify-center">
				<p class="text-muted-foreground">No Data</p>
			</div>
		{:else}
			<Sheet.Header>
				<div class="flex items-start justify-between gap-2">
					<div class="flex flex-col gap-1.5">
						<Sheet.Title>Application Details</Sheet.Title>
						<Sheet.Description class="flex items-center gap-2">
							<StatusBadge status={data.status} />
							<span class="text-xs">{data.application_number ?? 'No app number'}</span>
						</Sheet.Description>
					</div>
					<Button
						variant="outline"
						size="sm"
						href="/application/{data.application_id}"
						data-sveltekit-preload-data="off"
					>
						<IconMaximize data-icon="inline-start" /> Full View
					</Button>
				</div>
			</Sheet.Header>

			<div class="flex flex-col gap-6 px-4 pb-8">
				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Invention
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Title of Invention</dt>
							<dd class="font-medium">{data.title_of_invention}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Type of Invention</dt>
							<dd class="font-medium">{data.type_of_invention?.name ?? 'N/A'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Pre-Protection Status</dt>
							<dd class="font-medium">{data.pre_protection_status?.name ?? 'N/A'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Office Action</dt>
							<dd class="font-medium">{data.type_of_office_action?.name ?? 'N/A'}</dd>
						</div>
						<div class="sm:col-span-2">
							<dt class="text-muted-foreground">Inventor(s)</dt>
							<dd class="font-medium">
								{data.inventor_names.length > 0 ? data.inventor_names.join(', ') : 'N/A'}
							</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Client
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Name</dt>
							<dd class="font-medium">{getClientName(data)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Email</dt>
							<dd class="font-medium">{data.client_profiles?.email ?? 'N/A'}</dd>
						</div>
						<div class="sm:col-span-2">
							<dt class="text-muted-foreground">Contact Details</dt>
							<dd class="font-medium">
								{data.contact_details.length > 0 ? data.contact_details.join(', ') : 'N/A'}
							</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Dates
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Filing Date</dt>
							<dd class="font-medium">{formatDate(data.filling_date)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Deadline</dt>
							<dd class="font-medium">{formatDate(data.deadline)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Date Created</dt>
							<dd class="font-medium">{formatDate(data.created_at)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Team Assigned</dt>
							<dd class="font-medium">{data.team_assigned ?? 'N/A'}</dd>
						</div>
					</dl>
				</section>
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
