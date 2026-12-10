<script lang="ts">
	import type { PageProps } from './$types';
	import StatusBadge from '$lib/features/applications/components/StatusBadge.svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { IconBriefcase, IconLock } from '@tabler/icons-svelte';
	import { formatDate } from '$lib/utils/formatter';
	import type { ApplicationStatus } from '$lib/features/applications/types';

	let { data }: PageProps = $props();

	const target = $derived(data.target);
</script>

<div class="rounded-xl border bg-card text-card-foreground shadow-sm">
	<!-- Card Header -->
	<div class="flex items-center justify-between p-6 pb-4">
		<div class="flex items-center gap-3">
			<div
				class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
			>
				<IconBriefcase class="size-4 text-primary" />
			</div>
			<div>
				<h2 class="text-base font-bold text-foreground">Assigned Client Cases</h2>
				<p class="text-xs text-muted-foreground">
					Applications assigned to the <span class="font-medium">{target.role}</span> team
				</p>
			</div>
		</div>
		<Badge variant="secondary" class="text-xs">
			{data.cases.length} case{data.cases.length === 1 ? '' : 's'}
		</Badge>
	</div>

	{#if !data.can.viewCases}
		<!-- Locked: viewer lacks applications.view -->
		<div class="mx-6 mb-6 flex items-start gap-3 rounded-lg border bg-muted/40 p-4">
			<IconLock class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
			<div>
				<p class="text-sm font-medium text-foreground">Case portfolio restricted</p>
				<p class="text-xs text-muted-foreground">
					You need the <span class="font-semibold">View Applications</span> permission to inspect this
					team's assigned cases.
				</p>
			</div>
		</div>
	{:else if !data.caseBearing}
		<!-- Administrative roles never hold case assignments -->
		<div class="mx-6 mb-6 rounded-lg border bg-muted/40 p-6 text-center">
			<p class="text-sm font-medium text-foreground">No case portfolio for this role</p>
			<p class="mt-1 text-xs text-muted-foreground">
				Client cases are assigned to operational teams (e.g. Patent Team, TM Team, Copyright Team).
				The <span class="font-medium">{target.role}</span> role is administrative and never receives case
				assignments.
			</p>
		</div>
	{:else if data.cases.length === 0}
		<div class="mx-6 mb-6 rounded-lg border bg-muted/40 p-6 text-center">
			<p class="text-sm font-medium text-foreground">No active cases assigned</p>
			<p class="mt-1 text-xs text-muted-foreground">
				The {target.role} team has no unarchived applications right now (or none visible to your own access
				level).
			</p>
		</div>
	{:else}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="pl-6">Application</Table.Head>
					<Table.Head>Client</Table.Head>
					<Table.Head>Status</Table.Head>
					<Table.Head>Deadline</Table.Head>
					<Table.Head>Filed</Table.Head>
					<Table.Head class="pr-6 text-right">Open</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.cases as item (item.application_id)}
					<Table.Row>
						<Table.Cell class="pl-6">
							<div class="flex flex-col">
								<span class="max-w-72 truncate text-sm font-medium">
									{item.title_of_invention}
								</span>
								<span class="text-[11px] text-muted-foreground">
									{item.application_number ?? 'No application number'}
								</span>
							</div>
						</Table.Cell>
						<Table.Cell class="text-sm">{item.client_name ?? 'N/A'}</Table.Cell>
						<Table.Cell>
							<StatusBadge status={item.status as ApplicationStatus} />
						</Table.Cell>
						<Table.Cell class="text-sm">{formatDate(item.deadline)}</Table.Cell>
						<Table.Cell class="text-sm">{formatDate(item.created_at)}</Table.Cell>
						<Table.Cell class="pr-6 text-right">
							<Button
								variant="outline"
								size="sm"
								href="/application/{item.application_id}"
								class="h-7 text-xs"
							>
								View
							</Button>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</div>
