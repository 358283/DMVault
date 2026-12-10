<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { IconAlertTriangle, IconRestore } from '@tabler/icons-svelte';
	import type { BackupSnapshotOption } from '../types';

	/** Restore entry point - picking a snapshot opens the confirm dialog. */
	interface Props {
		snapshots: BackupSnapshotOption[];
		canManage: boolean;
		onRequestRestore: (folder: string) => void;
	}

	let { snapshots, canManage, onRequestRestore }: Props = $props();

	let selected = $state('');

	const selectedLabel = $derived(
		snapshots.find((snapshot) => snapshot.folder === selected)?.label ?? 'Select a snapshot'
	);
</script>

<Card.Root class="flex flex-col border-destructive/30">
	<Card.Header class="flex flex-row items-center gap-2">
		<IconRestore class="size-5 text-muted-foreground" />
		<div>
			<Card.Title>Disaster Recovery</Card.Title>
			<Card.Description>Revert the database and stored files to a prior snapshot</Card.Description>
		</div>
	</Card.Header>
	<Card.Content class="flex flex-1 flex-col gap-4">
		<div class="space-y-2">
			<Label for="restore-snapshot">Target snapshot</Label>
			<Select.Root type="single" value={selected} onValueChange={(v) => (selected = v)}>
				<Select.Trigger id="restore-snapshot" class="w-full" disabled={!canManage}>
					{selectedLabel}
				</Select.Trigger>
				<Select.Content>
					<Select.Group>
						{#each snapshots as snapshot (snapshot.folder)}
							<Select.Item value={snapshot.folder}>{snapshot.label}</Select.Item>
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
		</div>

		<p class="flex items-start gap-1.5 text-xs text-muted-foreground">
			<IconAlertTriangle class="mt-0.5 size-3.5 shrink-0 text-destructive" />
			Restoring overwrites live data. Everything changed after the snapshot is permanently lost.
		</p>

		<div class="mt-auto">
			<Button
				variant="destructive"
				class="w-full gap-2"
				disabled={!canManage || !selected || snapshots.length === 0}
				onclick={() => onRequestRestore(selected)}
			>
				<IconRestore class="size-4" />
				Restore System State
			</Button>
			{#if !canManage}
				<p class="mt-2 text-center text-xs text-muted-foreground">
					Only System Admins can run a restore.
				</p>
			{:else if snapshots.length === 0}
				<p class="mt-2 text-center text-xs text-muted-foreground">
					No completed backups available to restore from.
				</p>
			{/if}
		</div>
	</Card.Content>
</Card.Root>
