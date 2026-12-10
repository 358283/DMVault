<script lang="ts">
	import type { ReportHighlight } from '../types';

	interface Props {
		highlights: ReportHighlight[];
		companyName: string;
		contactInfo: string;
		registeredAddress: string;
	}

	let { highlights, companyName, contactInfo, registeredAddress }: Props = $props();

	const dotColors: Record<ReportHighlight['type'], string> = {
		positive: 'bg-emerald-500',
		neutral: 'bg-blue-500',
		negative: 'bg-red-500'
	};
</script>

<div class="mt-6 border-t border-border pt-4">
	<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
		<div>
			<h4 class="mb-2 text-sm font-semibold text-foreground">Key Highlights</h4>
			<div class="space-y-2">
				{#each highlights as highlight (highlight.text)}
					<div class="flex items-start gap-2">
						<span
							class="mt-1.5 size-2 shrink-0 rounded-full {dotColors[highlight.type]}"
							aria-hidden="true"
						></span>
						<p class="text-xs text-muted-foreground">{highlight.text}</p>
					</div>
				{/each}
			</div>
		</div>
		<div>
			<h4 class="mb-2 text-sm font-semibold text-foreground">Contact Information</h4>
			<div class="space-y-1 text-xs text-muted-foreground">
				<p>{companyName}</p>
				{#if registeredAddress}
					<p>{registeredAddress}</p>
				{/if}
				{#if contactInfo}
					<p>{contactInfo}</p>
				{/if}
			</div>
		</div>
	</div>
</div>
