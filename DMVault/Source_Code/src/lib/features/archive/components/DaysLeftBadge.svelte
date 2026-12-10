<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { getDaysRemainingUrgency } from '../types';

	interface Props {
		days: number;
	}

	let { days }: Props = $props();

	const urgency = $derived(getDaysRemainingUrgency(days));
	const label = $derived(days === 0 ? 'Purges today' : `${days} day${days === 1 ? '' : 's'} left`);
</script>

{#if urgency === 'critical'}
	<Badge variant="destructive" class="font-semibold">{label}</Badge>
{:else if urgency === 'warning'}
	<Badge
		variant="outline"
		class="border-amber-500/30 bg-amber-500/10 font-medium text-amber-600 dark:text-amber-400"
	>
		{label}
	</Badge>
{:else}
	<Badge variant="secondary">{label}</Badge>
{/if}
