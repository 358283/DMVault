<script lang="ts">
	import {
		IconFileAnalytics,
		IconShieldLock,
		IconUser,
		IconUsersGroup
	} from '@tabler/icons-svelte';
	import type { Icon as TablerIcon } from '@tabler/icons-svelte';
	import { REPORT_TYPE_META, type ReportType } from '../types';

	interface Props {
		selected: ReportType;
		onselect: (type: ReportType) => void;
	}

	let { selected, onselect }: Props = $props();

	const reports: { type: ReportType; icon: TablerIcon }[] = [
		{ type: 'filings', icon: IconFileAnalytics },
		{ type: 'clients', icon: IconUsersGroup },
		{ type: 'integrity', icon: IconShieldLock },
		{ type: 'client', icon: IconUser }
	];
</script>

<div
	class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
	role="radiogroup"
	aria-label="Report type"
>
	{#each reports as report (report.type)}
		{@const isActive = selected === report.type}
		{@const meta = REPORT_TYPE_META[report.type]}
		<button
			type="button"
			role="radio"
			aria-checked={isActive}
			class="flex items-start gap-3 rounded-lg border p-4 text-left transition-all duration-200
				{isActive
				? 'border-primary bg-primary/5 shadow-sm ring-2 ring-primary/20'
				: 'border-border/80 bg-card hover:border-primary/30 hover:bg-muted/50'}"
			onclick={() => onselect(report.type)}
		>
			<div
				class="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border transition-colors
					{isActive
					? 'border-primary/20 bg-primary/10 text-primary'
					: 'border-border/60 bg-muted text-muted-foreground'}"
			>
				<report.icon class="size-4" />
			</div>
			<div class="min-w-0">
				<p class="text-sm font-semibold {isActive ? 'text-primary' : 'text-foreground'}">
					{meta.title}
				</p>
				<p class="mt-0.5 text-xs text-muted-foreground">{meta.description}</p>
			</div>
		</button>
	{/each}
</div>
