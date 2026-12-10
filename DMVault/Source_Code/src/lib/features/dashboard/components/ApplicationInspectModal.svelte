<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { FileText, Calendar, AlertTriangle, User, Building, ExternalLink } from '@lucide/svelte';
	import { getStatusHsl } from '$lib/features/applications/status-styles';
	import type { ApplicationStatus } from '$lib/features/applications/types';
	import { formatDueDate, type DashboardCase } from '../types';

	let {
		open = $bindable(false),
		application = null
	}: {
		open: boolean;
		application: DashboardCase | null;
	} = $props();

	const clientDossierHref = $derived(
		application?.client_id ? `/client/${application.client_id}` : '/client'
	);
</script>

<Dialog.Root bind:open>
	{#if application}
		<Dialog.Content class="sm:max-w-xl">
			<Dialog.Header class="space-y-3">
				<div class="flex flex-wrap items-center gap-2 pr-6">
					{#if application.application_number}
						<Badge
							variant="outline"
							class="border-primary/30 px-2.5 py-0.5 font-mono text-xs text-primary"
						>
							{application.application_number}
						</Badge>
					{:else}
						<Badge
							class="border-0 bg-amber-500/15 px-2.5 py-0.5 font-mono text-xs text-amber-600 dark:text-amber-400"
						>
							NO IPOPHIL ID
						</Badge>
					{/if}

					{#if application.is_overdue}
						<Badge
							class="border border-rose-500/30 bg-rose-500/15 font-medium text-rose-600 dark:text-rose-400"
						>
							Overdue
						</Badge>
					{:else}
						{@const hsl = getStatusHsl(application.status as ApplicationStatus)}
						<Badge
							variant="outline"
							class="font-medium whitespace-nowrap"
							style="background-color: hsl({hsl} / 0.12); color: hsl({hsl}); border-color: hsl({hsl} / 0.3);"
						>
							{application.status}
						</Badge>
					{/if}
				</div>

				<Dialog.Title class="font-heading text-xl leading-snug font-bold">
					{application.title}
				</Dialog.Title>

				<Dialog.Description class="text-xs text-muted-foreground">
					IP Consultancy Filing Detail & Compliance Ledger Record
				</Dialog.Description>
			</Dialog.Header>

			<div class="space-y-4 py-2">
				<div class="grid grid-cols-2 gap-3 text-xs">
					<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-3">
						<div class="flex items-center gap-1.5 font-medium text-muted-foreground">
							<Building class="size-3.5 text-primary" />
							Client Name
						</div>
						<p class="font-semibold text-foreground">{application.client_name || 'N/A'}</p>
					</div>

					<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-3">
						<div class="flex items-center gap-1.5 font-medium text-muted-foreground">
							<FileText class="size-3.5 text-primary" />
							Invention Classification
						</div>
						<p class="font-semibold text-foreground">{application.type_name || 'N/A'}</p>
					</div>

					<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-3">
						<div class="flex items-center gap-1.5 font-medium text-muted-foreground">
							<Calendar class="size-3.5 text-primary" />
							Filing Deadline
						</div>
						<p
							class={application.is_overdue
								? 'flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400'
								: 'font-semibold text-foreground'}
						>
							{#if application.is_overdue}
								<AlertTriangle class="inline size-3.5" />
							{/if}
							{formatDueDate(application.deadline)}
						</p>
					</div>

					<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-3">
						<div class="flex items-center gap-1.5 font-medium text-muted-foreground">
							<User class="size-3.5 text-primary" />
							Assigned Team
						</div>
						<p class="font-semibold text-foreground">{application.team_assigned || 'N/A'}</p>
					</div>
				</div>

				<Separator />

				<div class="space-y-1.5 text-xs">
					<h4 class="font-heading font-semibold text-foreground">Notes</h4>
					<p
						class="rounded-lg border border-border/50 bg-card p-3 leading-relaxed text-muted-foreground"
					>
						{application.remarks || 'N/A'}
					</p>
				</div>
			</div>

			<Dialog.Footer class="flex flex-col justify-end gap-2 sm:flex-row">
				<Button variant="outline" class="gap-1.5" href={clientDossierHref}>
					Client Details
					<ExternalLink class="size-3.5" />
				</Button>
				<Button class="gap-1.5" href={`/application/${application.application_id}`}>
					Open Application
					<ExternalLink class="size-3.5" />
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	{/if}
</Dialog.Root>
