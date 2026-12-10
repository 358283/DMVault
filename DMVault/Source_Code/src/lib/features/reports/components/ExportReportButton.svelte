<script lang="ts">
	import {
		IconChevronDown,
		IconDownload,
		IconFileTypeCsv,
		IconFileTypePdf
	} from '@tabler/icons-svelte';
	import { buttonVariants } from '$lib/shadcn/components/ui/button';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { cn } from '$lib/shadcn/utils.js';
	import { toast } from 'svelte-sonner';

	interface Props {
		/** Async callback that builds and saves the report in the given format. */
		onExport: (format: 'pdf' | 'csv') => Promise<void>;
		disabled?: boolean;
	}

	let { onExport, disabled = false }: Props = $props();
	let isExporting = $state(false);

	async function handleExport(format: 'pdf' | 'csv') {
		isExporting = true;
		try {
			// Yield a frame so the UI can show the loading state
			await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
			await onExport(format);
			toast.success(`${format === 'pdf' ? 'PDF' : 'CSV'} exported successfully.`);
		} catch (err) {
			console.error(`${format.toUpperCase()} export failed:`, err);
			toast.error(`Failed to export ${format.toUpperCase()}. Please try again.`);
		} finally {
			isExporting = false;
		}
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-2')}
		disabled={isExporting || disabled}
	>
		{#if isExporting}
			<Spinner class="size-4" />
			Exporting…
		{:else}
			<IconDownload data-icon="inline-start" />
			Export
			<IconChevronDown data-icon="inline-end" />
		{/if}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-40">
		<DropdownMenu.Item
			class="cursor-pointer gap-2"
			onclick={() => handleExport('pdf')}
			disabled={isExporting || disabled}
		>
			<IconFileTypePdf />
			Export PDF
		</DropdownMenu.Item>
		<DropdownMenu.Item
			class="cursor-pointer gap-2"
			onclick={() => handleExport('csv')}
			disabled={isExporting || disabled}
		>
			<IconFileTypeCsv />
			Export CSV
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
