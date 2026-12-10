<script lang="ts">
	import { TrendingDown, TrendingUp } from '@lucide/svelte';
	import type { Component } from 'svelte';

	type Tone = 'blue' | 'emerald' | 'violet' | 'amber' | 'red';

	interface Props {
		icon: Component;
		label: string;
		value: string | number;
		subtitle?: string;
		tone?: Tone;
		/** Period-over-period delta badge (e.g. from `pctChange`). */
		delta?: { value: string; direction: 'up' | 'down' } | null;
		deltaCaption?: string;
	}

	let {
		icon: Icon,
		label,
		value,
		subtitle,
		tone = 'blue',
		delta = null,
		deltaCaption = ''
	}: Props = $props();

	const TONES: Record<Tone, { tile: string; value: string }> = {
		blue: {
			tile: 'border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400',
			value: 'text-blue-700 dark:text-blue-300'
		},
		emerald: {
			tile: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
			value: 'text-emerald-700 dark:text-emerald-300'
		},
		violet: {
			tile: 'border-violet-500/20 bg-violet-500/10 text-violet-600 dark:text-violet-400',
			value: 'text-violet-700 dark:text-violet-300'
		},
		amber: {
			tile: 'border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400',
			value: 'text-amber-700 dark:text-amber-300'
		},
		red: {
			tile: 'border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400',
			value: 'text-red-700 dark:text-red-300'
		}
	};

	const classes = $derived(TONES[tone]);
</script>

<div
	class="rounded-lg border border-border/80 bg-card p-4 transition-colors hover:border-primary/30"
>
	<div class="flex items-center gap-2">
		<div class="flex size-7 shrink-0 items-center justify-center rounded-md border {classes.tile}">
			<Icon class="size-3.5" />
		</div>
		<span class="truncate text-xs font-medium text-muted-foreground">{label}</span>
	</div>
	<p class="mt-2 text-2xl font-bold tracking-tight tabular-nums {classes.value}">{value}</p>
	<div class="mt-1 flex items-center gap-1 text-xs">
		{#if delta}
			<span
				class="inline-flex items-center gap-1 font-medium {delta.direction === 'up'
					? 'text-emerald-600 dark:text-emerald-400'
					: 'text-red-500 dark:text-red-400'}"
			>
				{#if delta.direction === 'up'}
					<TrendingUp class="size-3" />
				{:else}
					<TrendingDown class="size-3" />
				{/if}
				{delta.value}
			</span>
			{#if deltaCaption}
				<span class="text-muted-foreground">{deltaCaption}</span>
			{/if}
		{:else if subtitle}
			<span class="truncate text-muted-foreground">{subtitle}</span>
		{/if}
	</div>
</div>
