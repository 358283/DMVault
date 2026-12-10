<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { IconRefresh } from '@tabler/icons-svelte';
	import { POLL_INTERVALS } from '../types';

	/** Structural contract - satisfied by SystemHealthPageState. */
	export interface HealthToolbarState {
		autoPoll: boolean;
		intervalMs: number;
		isRefreshing: boolean;
		lastRefreshedLabel: string;
		setAutoPoll(on: boolean): void;
		setIntervalMs(ms: number): void;
		refreshNow(): Promise<void>;
	}

	interface Props {
		pageState: HealthToolbarState;
	}

	let { pageState }: Props = $props();

	const intervalLabel = $derived(
		POLL_INTERVALS.find((i) => i.value === pageState.intervalMs)?.label ?? '30s'
	);
</script>

<div class="flex shrink-0 flex-wrap items-center gap-3">
	<!-- Live pulse toggle + interval picker -->
	<div class="flex items-center gap-2.5">
		<button
			type="button"
			onclick={() => pageState.setAutoPoll(!pageState.autoPoll)}
			class="flex items-center gap-2 rounded-full border border-border/80 px-2.5 py-1 text-xs shadow-xs transition-colors hover:border-primary/40"
			title={pageState.autoPoll ? 'Pause live updates' : 'Resume live updates'}
			aria-pressed={pageState.autoPoll}
		>
			<span class="relative flex size-2">
				{#if pageState.autoPoll}
					<span
						class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60"
					></span>
				{/if}
				<span
					class="relative inline-flex size-2 rounded-full {pageState.autoPoll
						? 'bg-emerald-500'
						: 'bg-muted-foreground'}"
				></span>
			</span>
			<span class="font-medium {pageState.autoPoll ? 'text-foreground' : 'text-muted-foreground'}">
				{pageState.autoPoll ? 'Live' : 'Paused'}
			</span>
		</button>

		<Select.Root
			type="single"
			value={String(pageState.intervalMs)}
			onValueChange={(v: string) => pageState.setIntervalMs(Number(v))}
			disabled={!pageState.autoPoll}
		>
			<Select.Trigger class="h-7! w-[4.5rem]! px-2 text-xs" size="sm">
				{intervalLabel}
			</Select.Trigger>
			<Select.Content>
				<Select.Group>
					{#each POLL_INTERVALS as option (option.value)}
						<Select.Item value={String(option.value)} label={option.label} />
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
	</div>

	<span class="hidden font-mono text-xs text-muted-foreground sm:inline">
		Updated: {pageState.lastRefreshedLabel}
	</span>

	<Button
		variant="outline"
		size="sm"
		disabled={pageState.isRefreshing}
		onclick={() => pageState.refreshNow()}
		class="gap-2 border-border/80 text-xs shadow-xs hover:border-primary/40"
	>
		<IconRefresh class="size-3.5 {pageState.isRefreshing ? 'animate-spin text-primary' : ''}" />
		{pageState.isRefreshing ? 'Refreshing…' : 'Refresh'}
	</Button>
</div>
