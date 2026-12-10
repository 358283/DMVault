<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card/index.js';
	import Badge from '$lib/shadcn/components/ui/badge/badge.svelte';
	import {
		IconWorld,
		IconDatabase,
		IconChevronDown,
		IconCircleCheck,
		IconAlertCircle,
		IconCircleX,
		IconHelpCircle
	} from '@tabler/icons-svelte';
	import type { PlatformStatus } from '../types';
	import { componentStatusMeta, incidentStatusLabel, indicatorLevel } from '../helpers';
	import { STATUS_LEVEL_STYLES } from '../status-styles';
	import { formatDate, formatRelativeTime } from '$lib/utils/formatter';

	interface Props {
		platform: PlatformStatus;
	}

	let { platform }: Props = $props();

	let incidentsOpen = $state(false);

	const level = $derived(indicatorLevel(platform.indicator));
	const styles = $derived(STATUS_LEVEL_STYLES[level]);
	const Icon = $derived(
		level === 'ok'
			? IconCircleCheck
			: level === 'warn'
				? IconAlertCircle
				: level === 'bad'
					? IconCircleX
					: IconHelpCircle
	);
	const PlatformIcon = $derived(platform.platform === 'vercel' ? IconWorld : IconDatabase);
	const title = $derived(platform.platform === 'vercel' ? 'Vercel' : 'Supabase');
	const subtitle = $derived(
		platform.platform === 'vercel' ? 'Hosting & Edge Network' : 'Database, Auth & Storage'
	);
</script>

<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
	<Card.Header class="pb-3">
		<div class="flex items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<PlatformIcon class="size-5 text-muted-foreground" />
				<Card.Title class="text-base">{title}</Card.Title>
			</div>
			<Badge variant="outline" class="{styles.badge} gap-1.5">
				<Icon class="size-3.5" />
				{platform.status}
			</Badge>
		</div>
		<div class="flex items-center justify-between gap-2">
			<Card.Description>{subtitle}</Card.Description>
			{#if platform.uptime7d !== null}
				<span
					class="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums"
					title="Successful health probes over the sampled windows"
				>
					{platform.uptime7d}% uptime · 7d
				</span>
			{/if}
		</div>
	</Card.Header>

	<Card.Content class="space-y-4">
		<!-- Core components -->
		{#if platform.components.length > 0}
			<div class="flex flex-col gap-2.5 divide-y divide-border/50 text-sm">
				{#each platform.components as component (component.id)}
					{@const meta = componentStatusMeta(component.status)}
					<div class="flex items-center justify-between pt-2.5 first:pt-0">
						<span class="text-muted-foreground">{component.name}</span>
						<div
							class="flex items-center gap-1.5 font-medium {STATUS_LEVEL_STYLES[meta.level].text}"
						>
							<span class="inline-block size-1.5 rounded-full {STATUS_LEVEL_STYLES[meta.level].dot}"
							></span>
							<span class="text-xs">{meta.label}</span>
						</div>
					</div>
				{/each}
			</div>
		{:else if !platform.reachable}
			<p class="text-xs text-muted-foreground">Component status unavailable right now.</p>
		{/if}

		<!-- Recent incidents (expandable) -->
		<div class="border-t pt-3">
			<button
				type="button"
				onclick={() => (incidentsOpen = !incidentsOpen)}
				class="flex w-full items-center justify-between text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
				aria-expanded={incidentsOpen}
			>
				<span>
					Recent Platform Incidents
					{#if platform.incidents.length > 0}
						<span class="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums">
							{platform.incidents.length}
						</span>
					{/if}
				</span>
				<IconChevronDown
					class="size-3.5 transition-transform duration-200 {incidentsOpen ? 'rotate-180' : ''}"
				/>
			</button>

			{#if incidentsOpen}
				<div class="mt-3 space-y-2.5">
					{#if platform.incidents.length === 0}
						<p class="text-xs text-muted-foreground">No incidents reported in the recent window.</p>
					{:else}
						{#each platform.incidents as incident (incident.id)}
							<div class="rounded-lg border p-2.5 text-xs">
								<div class="flex items-start justify-between gap-2">
									<span class="leading-snug font-medium">{incident.name}</span>
									<Badge
										variant="outline"
										class="shrink-0 text-[10px] {incident.resolved_at
											? STATUS_LEVEL_STYLES.ok.badge
											: STATUS_LEVEL_STYLES.warn.badge}"
									>
										{incidentStatusLabel(incident.status)}
									</Badge>
								</div>
								<p class="mt-1 text-muted-foreground">
									{formatDate(incident.created_at)} · impact: {incident.impact}
									{#if incident.resolved_at}
										· resolved {formatRelativeTime(incident.resolved_at)}
									{/if}
								</p>
							</div>
						{/each}
					{/if}
				</div>
			{/if}
		</div>
	</Card.Content>
</Card.Root>
