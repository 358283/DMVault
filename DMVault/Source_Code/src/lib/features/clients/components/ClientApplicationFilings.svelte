<script lang="ts">
	import type { ClientFiling } from '$lib/features/applications/types';
	import StatusBadge from '$lib/features/applications/components/StatusBadge.svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { formatDate } from '$lib/utils/formatter';
	import { FileText, ScrollText, SquareArrowOutUpRight } from '@lucide/svelte';

	interface Props {
		applications: ClientFiling[];
	}

	let { applications }: Props = $props();

	const countLabel = $derived(
		`${applications.length} ${applications.length === 1 ? 'FILING' : 'FILINGS'}`
	);
</script>

<div class="rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
	<!-- Card Header -->
	<div class="flex items-center justify-between border-b pb-4">
		<div class="flex items-center gap-3">
			<div
				class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
			>
				<ScrollText class="size-4 text-primary" />
			</div>
			<h2 class="text-base font-bold text-foreground">Application Filings</h2>
		</div>
		<Badge variant="outline" class="text-[10px] font-bold tracking-wider uppercase">
			{countLabel}
		</Badge>
	</div>

	{#if applications.length > 0}
		<!-- Filings List -->
		<div class="mt-6 space-y-4">
			{#each applications as filing (filing.application_id)}
				<div
					class="flex flex-col gap-4 rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60 sm:flex-row sm:items-center sm:justify-between"
				>
					<div class="flex min-w-0 items-start gap-4">
						<!-- Filing Icon -->
						<div
							class="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-background text-muted-foreground"
						>
							<FileText class="size-4" />
						</div>

						<!-- Filing Meta -->
						<div class="min-w-0 space-y-1.5">
							<div class="flex flex-wrap items-center gap-2">
								<Badge variant="secondary" class="font-mono text-[10px] tracking-wide">
									{filing.application_number ?? 'N/A'}
								</Badge>
								<Badge variant="outline" class="text-[10px] font-bold tracking-wider uppercase">
									{filing.type_of_invention?.name ?? 'N/A'}
								</Badge>
								<StatusBadge status={filing.status} />
							</div>
							<p class="text-sm font-semibold text-foreground">{filing.title_of_invention}</p>
							<p class="text-xs text-muted-foreground">
								Filing Date:
								<span class="font-medium text-foreground">
									{formatDate(filing.filling_date)}
								</span>
							</p>
						</div>
					</div>

					<Button
						variant="outline"
						size="sm"
						href="/application/{filing.application_id}"
						class="shrink-0 gap-2 self-start text-xs sm:self-center"
					>
						View Application
						<SquareArrowOutUpRight class="size-3.5" />
					</Button>
				</div>
			{/each}
		</div>
	{:else}
		<!-- Empty State -->
		<div
			class="mt-6 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-10 text-center"
		>
			<div
				class="flex size-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground"
			>
				<FileText class="size-4" />
			</div>
			<p class="text-sm font-medium text-foreground">No application filings yet</p>
			<p class="text-xs text-muted-foreground">
				Applications filed for this client will appear here.
			</p>
		</div>
	{/if}
</div>
