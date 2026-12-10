<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { IconFile, IconFileDescription, IconUsers } from '@tabler/icons-svelte';
	import { ARCHIVE_KIND_LABELS, type ArchiveKind } from '../types';

	interface Props {
		kind: ArchiveKind;
	}

	let { kind }: Props = $props();

	const styles: Record<ArchiveKind, string> = {
		client: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400',
		application: 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400',
		file: 'border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-400'
	};
</script>

<Badge variant="outline" class="gap-1.5 {styles[kind]}">
	{#if kind === 'client'}
		<IconUsers class="size-3" />
	{:else if kind === 'application'}
		<IconFileDescription class="size-3" />
	{:else}
		<IconFile class="size-3" />
	{/if}
	{ARCHIVE_KIND_LABELS[kind]}
</Badge>
