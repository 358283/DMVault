<script lang="ts">
	interface Props {
		changes: Record<string, { old: unknown; new: unknown }> | null | undefined;
		eventType: string;
	}

	const { changes, eventType }: Props = $props();

	function formatFieldName(field: string): string {
		return field.replace(/_/g, ' ');
	}

	function displayValue(val: unknown): string {
		if (val === null || val === undefined) return 'N/A';
		if (typeof val === 'object') return JSON.stringify(val, null, 2);
		return String(val);
	}

	const isIntegrityCheck = $derived(eventType === 'Verified Integrity');
</script>

{#if changes && Object.keys(changes).length > 0}
	<div class="flex flex-col gap-3">
		{#each Object.entries(changes) as [field, diff] (field)}
			<div class="rounded-lg border bg-muted/30 p-3">
				<p class="mb-2 text-xs font-semibold text-muted-foreground capitalize">
					{formatFieldName(field)}
				</p>
				{#if isIntegrityCheck}
					<div class="flex flex-col gap-1.5">
						{#if diff.old !== undefined}
							<div class="flex items-start gap-2">
								<span class="mt-0.5 size-2 shrink-0 rounded-full bg-amber-500"></span>
								<div>
									<span class="text-xs text-muted-foreground">Result</span>
									<p class="font-mono text-xs break-all">{displayValue(diff.old)}</p>
								</div>
							</div>
						{/if}
						{#if diff.new !== undefined}
							<div class="flex items-start gap-2">
								<span
									class="mt-0.5 size-2 shrink-0 rounded-full {diff.new === 'pass' ||
									diff.new === true
										? 'bg-emerald-500'
										: 'bg-red-500'}"
								></span>
								<div>
									<span class="text-xs text-muted-foreground">Data</span>
									<p class="font-mono text-xs break-all">{displayValue(diff.new)}</p>
								</div>
							</div>
						{/if}
					</div>
				{:else}
					<div class="grid grid-cols-2 gap-2">
						<div>
							<span class="text-xs text-muted-foreground">Old</span>
							<p class="font-mono text-xs break-all text-red-600 dark:text-red-400">
								{displayValue(diff.old)}
							</p>
						</div>
						<div>
							<span class="text-xs text-muted-foreground">New</span>
							<p class="font-mono text-xs break-all text-emerald-600 dark:text-emerald-400">
								{displayValue(diff.new)}
							</p>
						</div>
					</div>
				{/if}
			</div>
		{/each}
	</div>
{:else}
	<p class="text-sm text-muted-foreground italic">No changes recorded.</p>
{/if}
