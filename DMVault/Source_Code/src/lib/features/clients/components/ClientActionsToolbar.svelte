<script lang="ts">
	import { FileText, Folder, Pencil, Sparkles } from '@lucide/svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Badge } from '$lib/shadcn/components/ui/badge';

	interface Props {
		isEditing: boolean;
		/** Client id used to deep-link into the client's file vault (`/files/[id]`). */
		clientId: string;
		canEdit?: boolean;
		/** Caller holds files.view → show the View Files shortcut. */
		canViewFiles?: boolean;
		/** Caller holds reports.view → show the Generate Report shortcut. */
		canViewReports?: boolean;
		onToggleEdit: () => void;
	}

	let {
		isEditing,
		clientId,
		canEdit = false,
		canViewFiles = false,
		canViewReports = false,
		onToggleEdit
	}: Props = $props();
</script>

<div class="flex items-center gap-3 rounded-xl border bg-card p-3 text-card-foreground shadow-sm">
	<Badge variant="outline" class="text-xs font-semibold text-muted-foreground uppercase">
		Actions
	</Badge>

	<!-- View Files Button → client vault (/files/[id]) -->
	{#if canViewFiles}
		<Button
			variant="outline"
			size="sm"
			href={`/files/${clientId}`}
			class="h-8 gap-2 text-xs font-medium"
		>
			<Folder class="size-3.5 text-muted-foreground" />
			View Files
		</Button>
	{/if}

	<!-- Generate Report Button → client report on /reports -->
	{#if canViewReports}
		<Button
			variant="outline"
			size="sm"
			href={`/reports?report=client&client=${clientId}`}
			class="h-8 gap-2 text-xs font-medium"
		>
			<FileText class="size-3.5 text-muted-foreground" />
			Generate Report
		</Button>
	{/if}

	<!-- Edit Action Button or Currently Editing Badge -->
	{#if isEditing}
		<Badge variant="secondary" class="h-8 gap-1.5 px-3 text-xs font-medium">
			<Sparkles class="size-3.5 text-primary" />
			Currently Editing
		</Badge>
	{:else}
		<Button
			variant="outline"
			size="sm"
			type="button"
			disabled={!canEdit}
			onclick={onToggleEdit}
			class="h-8 gap-2 text-xs font-medium"
		>
			<Pencil class="size-3.5 text-muted-foreground" />
			Edit Profile
		</Button>
	{/if}
</div>
