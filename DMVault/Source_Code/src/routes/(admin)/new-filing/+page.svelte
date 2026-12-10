<script lang="ts">
	import type { PageProps } from './$types';
	import { onMount, untrack } from 'svelte';
	import { FormsPageState } from './page.svelte';
	import { STEP_LABELS } from '$lib/features/forms/types';
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import IntakeStepper from '$lib/features/forms/components/IntakeStepper.svelte';
	import StepErrorSummary from '$lib/features/forms/components/StepErrorSummary.svelte';
	import ClientStep from '$lib/features/forms/components/ClientStep.svelte';
	import ApplicationStep from '$lib/features/forms/components/ApplicationStep.svelte';
	import DocumentsStep from '$lib/features/forms/components/DocumentsStep.svelte';
	import ReviewStep from '$lib/features/forms/components/ReviewStep.svelte';
	import ResumeDraftDialog from '$lib/features/forms/components/ResumeDraftDialog.svelte';
	import LoadingOverlay from '$lib/shared/components/LoadingOverlay.svelte';
	import { formatRelativeTime } from '$lib/utils/formatter';
	import { IconArrowLeft, IconArrowRight, IconCloudCheck, IconSend } from '@tabler/icons-svelte';

	let { data }: PageProps = $props();

	const form = new FormsPageState(untrack(() => data.user.id));

	onMount(() => {
		form.initDraft();
	});

	// Background auto-save: any state change schedules a debounced persist.
	$effect(() => {
		void [
			form.client,
			form.application,
			form.files,
			form.skipFiles,
			form.currentStep,
			form.maxVisitedStep
		];
		form.scheduleSave();
	});

	// Ticking "saved … ago" label.
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 15_000);
		return () => clearInterval(timer);
	});
	const savedLabel = $derived.by(() => {
		void now;
		if (!form.lastSavedAt) return null;
		const seconds = Math.floor((Date.now() - new Date(form.lastSavedAt).getTime()) / 1000);
		return seconds < 15
			? 'Draft saved just now'
			: `Draft saved ${formatRelativeTime(form.lastSavedAt)}`;
	});
</script>

<div class="flex flex-1 flex-col gap-4">
	<!-- ─── Header ─── -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="flex flex-col gap-1">
			<h2 class="font-heading text-2xl font-bold tracking-tight">New IP Application</h2>
			<p class="text-sm text-muted-foreground">
				Register a client intake. Manages records, team assignment, and encrypted documents.
			</p>
		</div>
		{#if savedLabel}
			<div
				class="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground"
			>
				<IconCloudCheck class="size-3.5 text-primary" />
				<span aria-live="polite">{savedLabel}</span>
			</div>
		{/if}
	</div>

	<div class="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
		<!-- ─── Stepper ─── -->
		<Card.Root class="gap-0 self-start py-4 lg:sticky lg:top-[calc(4rem+1.5rem)]">
			<Card.Content class="px-3">
				<IntakeStepper
					currentStep={form.currentStep}
					maxVisitedStep={form.maxVisitedStep}
					stepComplete={form.stepComplete}
					stepIssues={form.stepIssues}
					attemptedSteps={form.attemptedSteps}
					onGoToStep={(step) => form.goToStep(step)}
				/>
			</Card.Content>
		</Card.Root>

		<!-- ─── Active step: standalone header bar; body is background-free ─── -->
		<div class="flex flex-col gap-4">
			<div class="rounded-xl border border-border bg-card px-6 py-4 text-card-foreground">
				<h3 class="text-base font-semibold">{STEP_LABELS[form.currentStep]}</h3>
				<p class="text-sm text-muted-foreground">
					Step {form.currentStep + 1} of {STEP_LABELS.length}
				</p>
			</div>

			<div class="px-2 py-2 sm:px-4">
				<StepErrorSummary issues={form.currentIssues} />

				{#if form.currentStep === 0}
					<ClientStep {form} clients={data.clients} showErrors={form.attemptedSteps[0]} />
				{:else if form.currentStep === 1}
					<ApplicationStep
						{form}
						inventionTypes={data.inventionTypes}
						showErrors={form.attemptedSteps[1]}
					/>
				{:else if form.currentStep === 2}
					<DocumentsStep {form} showErrors={form.attemptedSteps[2]} />
				{:else}
					<ReviewStep
						{form}
						clients={data.clients}
						inventionTypes={data.inventionTypes}
						teamRoles={data.teamRoles}
						viewerRole={data.viewerRole}
						showErrors={form.attemptedSteps[3]}
					/>
				{/if}
			</div>
		</div>
	</div>

	<!-- ─── Sticky navigation bar (attached to the screen, not the card) ─── -->
	<div
		class="sticky bottom-0 z-30 -mx-4 mt-4 -mb-4 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:-mx-6 md:-mb-6 md:px-6"
	>
		<!-- Stage indicator -->
		<div class="flex items-center gap-2 text-sm text-muted-foreground">
			<span class="font-medium text-foreground">
				Stage {form.currentStep + 1} of {STEP_LABELS.length}:
			</span>
			<span class="font-semibold text-foreground">{STEP_LABELS[form.currentStep]}</span>
		</div>

		<div class="flex items-center gap-3">
			{#if form.uploadProgress}
				<span class="hidden max-w-56 truncate text-xs text-muted-foreground sm:block">
					{form.uploadProgress}
				</span>
			{/if}

			<Button
				type="button"
				variant="outline"
				onclick={() => form.prevStep()}
				disabled={form.currentStep === 0 || form.submitting}
			>
				<IconArrowLeft data-icon="inline-start" />
				Previous
			</Button>

			{#if form.currentStep === STEP_LABELS.length - 1}
				<Button type="button" onclick={() => form.submit()} disabled={form.submitting}>
					{#if form.submitting}
						<Spinner data-icon="inline-start" />
						{form.uploadProgress ? 'Uploading…' : 'Submitting…'}
					{:else}
						<IconSend data-icon="inline-start" />
						Submit Application
					{/if}
				</Button>
			{:else}
				<Button type="button" onclick={() => form.nextStep()} disabled={form.submitting}>
					Continue
					<IconArrowRight data-icon="inline-end" />
				</Button>
			{/if}
		</div>
	</div>
</div>

<ResumeDraftDialog {form} />

<LoadingOverlay
	open={form.submitting}
	label={form.uploadProgress ? form.uploadProgress : 'Submitting your application…'}
/>
