<script lang="ts">
	import { APPLICATION_STATUS, type ApplicationStatus } from '$lib/features/applications/types';
	import { getStatusHsl } from '$lib/features/applications/status-styles';

	interface Props {
		currentStatus: ApplicationStatus;
	}

	let { currentStatus }: Props = $props();

	const currentIndex = $derived(APPLICATION_STATUS.indexOf(currentStatus));
	const currentHsl = $derived(getStatusHsl(currentStatus));
</script>

<!-- Per-application linear pipeline: past = emerald, current = status HSL, future = muted -->
<div class="flex w-full items-baseline gap-3 overflow-x-auto py-2">
	{#each APPLICATION_STATUS as stage, i (stage)}
		{@const isPast = i < currentIndex}
		{@const isCurrent = i === currentIndex}

		<div class="flex shrink-0 flex-col items-start gap-1">
			<span
				class="text-xs leading-tight font-semibold whitespace-nowrap {!isPast && !isCurrent
					? 'text-muted-foreground/50'
					: ''}"
				class:text-emerald-600={isPast}
				class:dark:text-emerald-400={isPast}
				style={isCurrent ? `color: hsl(${currentHsl})` : undefined}
			>
				{stage}
			</span>
			<div
				class="h-1 w-full min-w-12 rounded-full transition-colors duration-300"
				class:bg-emerald-500={isPast}
				class:bg-muted={!isPast && !isCurrent}
				style={isCurrent ? `background-color: hsl(${currentHsl})` : undefined}
			></div>
		</div>
	{/each}
</div>
