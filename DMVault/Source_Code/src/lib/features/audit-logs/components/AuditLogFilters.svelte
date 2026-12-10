<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Button } from '$lib/shadcn/components/ui/button';
	import AuditLogMultiSelect from './AuditLogMultiSelect.svelte';
	import { IconFilter } from '@tabler/icons-svelte';
	import {
		AUDIT_ACTOR_SYSTEM,
		serializeMulti,
		type AuditLogActorOption,
		type AuditLogEventTypeOption,
		type AuditLogSeverity
	} from '../types';

	interface Props {
		severities: string[];
		eventTypes: string[];
		actors: string[];
		eventTypeOptions: AuditLogEventTypeOption[];
		actorOptions: AuditLogActorOption[];
		/** Value selections held by this panel (drives the trigger badge). */
		activeCount: number;
		onChange: (updates: Record<string, string | null>) => void;
		onClear: () => void;
	}

	const {
		severities,
		eventTypes,
		actors,
		eventTypeOptions,
		actorOptions,
		activeCount,
		onChange,
		onClear
	}: Props = $props();

	const SEVERITY_OPTIONS: { value: AuditLogSeverity; label: string }[] = [
		{ value: 'danger', label: 'Danger' },
		{ value: 'warning', label: 'Warning' },
		{ value: 'notice', label: 'Notice' },
		{ value: 'neutral', label: 'Neutral' }
	];

	/** Event categories come from the trail itself, so the list cannot drift. */
	const categoryOptions = $derived(
		eventTypeOptions.map((option) => ({
			value: option.event_type,
			label: option.event_type,
			hint: option.event_count > 0 ? String(option.event_count) : undefined
		}))
	);

	const actorChoices = $derived([
		{ value: AUDIT_ACTOR_SYSTEM, label: 'System (no actor)' },
		...actorOptions
			.filter((option) => option.actor_id !== null)
			.map((option) => ({
				value: option.actor_id as string,
				label: option.full_name || 'Unknown user'
			}))
	]);
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="relative">
				<IconFilter data-icon="inline-start" /> Filters
				{#if activeCount > 0}
					<span
						class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground shadow-sm"
					>
						{activeCount}
					</span>
				{/if}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-80" align="start">
		<div class="flex flex-col gap-4">
			<div class="flex items-center justify-between border-b pb-2">
				<h4 class="text-sm font-semibold">Filter Audit Logs</h4>
				{#if activeCount > 0}
					<Button
						variant="ghost"
						size="sm"
						class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
						onclick={onClear}
					>
						Clear all
					</Button>
				{/if}
			</div>

			<AuditLogMultiSelect
				label="Severity"
				options={SEVERITY_OPTIONS}
				selected={severities}
				onChange={(values) => onChange({ severity: serializeMulti(values) })}
			/>

			<AuditLogMultiSelect
				label="Event Category"
				options={categoryOptions}
				selected={eventTypes}
				emptyHint="No event categories recorded yet."
				onChange={(values) => onChange({ event_type: serializeMulti(values) })}
			/>

			<AuditLogMultiSelect
				label="Actor"
				options={actorChoices}
				selected={actors}
				emptyHint="No actors recorded yet."
				onChange={(values) => onChange({ actor: serializeMulti(values) })}
			/>

			<p class="border-t pt-2 text-xs text-muted-foreground">
				Selections within a filter match any value; different filters combine.
			</p>
		</div>
	</Popover.Content>
</Popover.Root>
