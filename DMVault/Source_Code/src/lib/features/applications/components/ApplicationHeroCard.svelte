<script lang="ts">
	import type { IpApplication } from '../types';
	import { getClientName } from '../utils';
	import { formatDate } from '$lib/utils/formatter';
	import StatusBadge from './StatusBadge.svelte';
	import DeadlineBadge from './DeadlineBadge.svelte';
	import CopyButton from '$lib/shared/components/CopyButton.svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import {
		IconAlarm,
		IconCalendar,
		IconClock,
		IconFileDescription,
		IconHash,
		IconMail,
		IconUser
	} from '@tabler/icons-svelte';

	interface Props {
		app: IpApplication;
		isEditing?: boolean;
	}

	let { app, isEditing = false }: Props = $props();

	const clientName = $derived(getClientName(app));
	const clientEmail = $derived(app.client_profiles?.email ?? null);
</script>

<div class="rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
	<!-- Top Info Header -->
	<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex items-start gap-4">
			<div
				class="flex size-14 shrink-0 items-center justify-center rounded-xl border bg-muted text-foreground shadow-xs"
			>
				<IconFileDescription class="size-7 text-primary" />
			</div>
			<div class="min-w-0 space-y-1.5">
				<div class="flex flex-wrap items-center gap-3">
					<h1 class="text-2xl font-bold tracking-tight break-words text-foreground">
						{app.title_of_invention}
					</h1>
					<StatusBadge status={app.status} />
					{#if isEditing}
						<Badge variant="secondary" class="text-xs">Editing</Badge>
					{/if}
				</div>
				<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
					<a
						href="/client/{app.client_id}"
						class="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
					>
						<IconUser class="size-3.5" />
						<strong class="font-medium">{clientName}</strong>
					</a>
					<span class="text-muted-foreground/40">•</span>
					<span class="inline-flex items-center gap-1.5">
						<IconCalendar class="size-3.5" />
						Recorded:
						<strong class="font-medium text-foreground">{formatDate(app.created_at)}</strong>
					</span>
					<span class="text-muted-foreground/40">•</span>
					<span class="inline-flex items-center gap-1.5">
						<IconClock class="size-3.5" />
						Last Updated:
						<strong class="font-medium text-foreground">{formatDate(app.updated_at)}</strong>
					</span>
				</div>
			</div>
		</div>
	</div>

	<!-- 4 Quick Stats / Summary Pills -->
	<div class="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
		<!-- Application Number -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconHash class="size-3.5" />
				<span>Application Number</span>
			</div>
			{#if app.application_number}
				<div class="mt-1.5 flex items-center gap-1">
					<p class="truncate font-mono text-sm font-semibold text-foreground">
						{app.application_number}
					</p>
					<CopyButton value={app.application_number} label="Application number" />
				</div>
			{:else}
				<p class="mt-1.5 text-sm font-semibold text-muted-foreground italic">Not assigned</p>
			{/if}
		</div>

		<!-- Client Email -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconMail class="size-3.5" />
				<span>Client Email</span>
			</div>
			{#if clientEmail}
				<div class="mt-1.5 flex items-center gap-1">
					<p class="truncate text-sm font-semibold text-foreground" title={clientEmail}>
						{clientEmail}
					</p>
					<CopyButton value={clientEmail} label="Client email" />
				</div>
			{:else}
				<p class="mt-1.5 text-sm font-semibold text-foreground">N/A</p>
			{/if}
		</div>

		<!-- Filing Date -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconCalendar class="size-3.5" />
				<span>Filing Date</span>
			</div>
			<p class="mt-1.5 text-sm font-semibold text-foreground">{formatDate(app.filling_date)}</p>
		</div>

		<!-- Statutory Deadline -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconAlarm class="size-3.5" />
				<span>Statutory Deadline</span>
			</div>
			<div class="mt-1.5 flex flex-wrap items-center gap-2">
				<p class="text-sm font-semibold text-foreground">{formatDate(app.deadline)}</p>
				<DeadlineBadge deadline={app.deadline} status={app.status} />
			</div>
		</div>
	</div>
</div>
