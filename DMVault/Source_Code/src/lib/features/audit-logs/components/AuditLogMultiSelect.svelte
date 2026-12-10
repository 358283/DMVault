<script lang="ts">
	import { cn } from '$lib/shadcn/utils';
	import { IconCheck } from '@tabler/icons-svelte';

	/**
	 * Checkable multi-select list used inside the audit-log filter popover.
	 *
	 * Deliberately not a popover-in-a-popover or a new dependency: the project
	 * ships no multi-select primitive, and the existing `AuditLogSort` panel
	 * already establishes this "list of toggles" pattern. Values OR together
	 * server-side, so no ordering is implied.
	 */
	export interface MultiSelectOption {
		value: string;
		label: string;
		/** Optional trailing hint, e.g. an event frequency count. */
		hint?: string;
	}

	interface Props {
		label: string;
		options: MultiSelectOption[];
		selected: string[];
		onChange: (values: string[]) => void;
		/** Shown instead of the list when there is nothing to choose from. */
		emptyHint?: string;
	}

	const {
		label,
		options,
		selected,
		onChange,
		emptyHint = 'No options available.'
	}: Props = $props();

	function toggle(value: string): void {
		onChange(
			selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]
		);
	}
</script>

<fieldset class="flex flex-col gap-1.5">
	<legend class="text-xs font-medium text-muted-foreground">{label}</legend>
	{#if options.length === 0}
		<p class="text-xs text-muted-foreground/70">{emptyHint}</p>
	{:else}
		<div class="flex max-h-44 flex-col gap-0.5 overflow-y-auto pe-1">
			{#each options as option (option.value)}
				<button
					type="button"
					class={cn(
						'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted',
						selected.includes(option.value) && 'bg-primary/10 text-primary'
					)}
					aria-pressed={selected.includes(option.value)}
					onclick={() => toggle(option.value)}
				>
					<span
						class={cn(
							'flex size-4 shrink-0 items-center justify-center rounded-sm border',
							selected.includes(option.value)
								? 'border-primary bg-primary text-primary-foreground'
								: 'border-input'
						)}
					>
						{#if selected.includes(option.value)}
							<IconCheck class="size-3" />
						{/if}
					</span>
					<span class="flex-1 truncate">{option.label}</span>
					{#if option.hint}
						<span class="shrink-0 text-xs text-muted-foreground">{option.hint}</span>
					{/if}
				</button>
			{/each}
		</div>
	{/if}
</fieldset>
