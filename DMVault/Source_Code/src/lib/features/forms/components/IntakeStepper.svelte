<script lang="ts">
	import { STEP_LABELS, STEP_DESCRIPTIONS } from '../types';
	import { cn } from '$lib/shadcn/utils';
	import {
		IconCircle,
		IconCircleCheckFilled,
		IconAlertCircleFilled,
		IconLock
	} from '@tabler/icons-svelte';

	interface Props {
		currentStep: number;
		maxVisitedStep: number;
		stepComplete: boolean[];
		stepIssues: { label: string }[][];
		attemptedSteps: boolean[];
		onGoToStep: (step: number) => void;
	}

	let { currentStep, maxVisitedStep, stepComplete, stepIssues, attemptedSteps, onGoToStep }: Props =
		$props();

	function statusOf(idx: number): 'complete' | 'issues' | 'active' | 'visited' | 'locked' {
		if (stepComplete[idx]) return 'complete';
		if (attemptedSteps[idx] && stepIssues[idx].length > 0) return 'issues';
		if (idx === currentStep) return 'active';
		if (idx <= maxVisitedStep) return 'visited';
		return 'locked';
	}
</script>

<!-- ─── Desktop: vertical stepper ─── -->
<nav class="hidden lg:block" aria-label="Intake steps">
	<ol class="relative flex flex-col gap-1">
		<!-- Track -->
		<div class="absolute top-4 bottom-4 left-[15px] w-px bg-border" aria-hidden="true"></div>

		{#each STEP_LABELS as label, idx (label)}
			{@const status = statusOf(idx)}
			{@const clickable = idx <= maxVisitedStep}
			<li>
				<button
					type="button"
					disabled={!clickable}
					onclick={() => onGoToStep(idx)}
					class={cn(
						'group relative flex w-full items-start gap-3 rounded-lg p-2 text-left transition-colors',
						clickable ? 'cursor-pointer hover:bg-accent/60' : 'cursor-not-allowed opacity-60',
						idx === currentStep && 'bg-accent/50'
					)}
					aria-current={idx === currentStep ? 'step' : undefined}
				>
					<span class="relative z-10 mt-0.5 shrink-0">
						{#if status === 'complete'}
							<IconCircleCheckFilled class="size-8 bg-card text-primary" />
						{:else if status === 'issues'}
							<IconAlertCircleFilled class="size-8 bg-card text-destructive" />
						{:else if status === 'locked'}
							<span
								class="flex size-8 items-center justify-center rounded-full border-2 border-muted-foreground/25 bg-card"
							>
								<IconLock class="size-3.5 text-muted-foreground/50" />
							</span>
						{:else}
							<span
								class={cn(
									'flex size-8 items-center justify-center rounded-full border-2 bg-card',
									idx === currentStep
										? 'border-primary'
										: 'border-muted-foreground/30 group-hover:border-muted-foreground/60'
								)}
							>
								<IconCircle
									class={cn(
										'size-2.5',
										idx === currentStep
											? 'fill-primary text-primary'
											: 'fill-muted-foreground/30 text-muted-foreground/30'
									)}
								/>
							</span>
						{/if}
					</span>
					<span class="min-w-0 flex-1 pt-1">
						<span
							class={cn(
								'block text-sm font-semibold',
								status === 'issues'
									? 'text-destructive'
									: idx === currentStep
										? 'text-foreground'
										: status === 'complete'
											? 'text-foreground'
											: 'text-muted-foreground'
							)}
						>
							{label}
						</span>
						<span class="mt-0.5 block text-xs text-muted-foreground">
							{#if status === 'issues'}
								{stepIssues[idx].length} issue{stepIssues[idx].length === 1 ? '' : 's'} remaining
							{:else if status === 'complete'}
								Completed
							{:else if idx === currentStep}
								{STEP_DESCRIPTIONS[idx]}
							{:else if clickable}
								Visited. Click to revisit
							{:else}
								{STEP_DESCRIPTIONS[idx]}
							{/if}
						</span>
					</span>
				</button>
			</li>
		{/each}
	</ol>
</nav>

<!-- ─── Mobile/Tablet: compact horizontal stepper ─── -->
<nav class="lg:hidden" aria-label="Intake steps">
	<ol class="flex items-center gap-1">
		{#each STEP_LABELS as label, idx (label)}
			{@const status = statusOf(idx)}
			{@const clickable = idx <= maxVisitedStep}
			<li class="min-w-0 flex-1">
				<button
					type="button"
					disabled={!clickable}
					onclick={() => onGoToStep(idx)}
					class={cn(
						'flex w-full flex-col items-center gap-1.5 rounded-md px-1 py-2 transition-colors',
						clickable ? 'cursor-pointer hover:bg-accent/60' : 'cursor-not-allowed opacity-60'
					)}
					aria-current={idx === currentStep ? 'step' : undefined}
				>
					<span class="shrink-0">
						{#if status === 'complete'}
							<IconCircleCheckFilled class="size-5 text-primary" />
						{:else if status === 'issues'}
							<IconAlertCircleFilled class="size-5 text-destructive" />
						{:else if status === 'locked'}
							<IconLock class="size-4 text-muted-foreground/50" />
						{:else}
							<span
								class={cn(
									'block size-2.5 rounded-full',
									idx === currentStep ? 'bg-primary' : 'bg-muted-foreground/30'
								)}
							></span>
						{/if}
					</span>
					<span
						class={cn(
							'w-full truncate text-center text-[11px] leading-tight font-medium',
							idx === currentStep ? 'text-foreground' : 'text-muted-foreground'
						)}
					>
						{label}
					</span>
				</button>
			</li>
			{#if idx < STEP_LABELS.length - 1}
				<li class="h-px w-3 shrink-0 bg-border sm:w-6" aria-hidden="true"></li>
			{/if}
		{/each}
	</ol>
</nav>
