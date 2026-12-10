<script lang="ts">
	import { IconBuilding, IconUser } from '@tabler/icons-svelte';

	interface Props {
		isIndividual: boolean;
	}

	let { isIndividual }: Props = $props();
</script>

{#if isIndividual}
	<span
		class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
	>
		<IconUser class="size-3.5 text-emerald-600 dark:text-emerald-400" />
		Individual
	</span>
{:else}
	<span
		class="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-300"
	>
		<IconBuilding class="size-3.5 text-blue-600 dark:text-blue-400" />
		Company / Org
	</span>
{/if}
