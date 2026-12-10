<script lang="ts">
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconFileTypeCsv } from '@tabler/icons-svelte';
	import { toast } from 'svelte-sonner';
	import { auditTrailFilename } from '../export';

	let isExporting = $state(false);

	/** Reads the server-provided filename, falling back to the shared convention. */
	function filenameFrom(res: Response): string {
		const disposition = res.headers.get('content-disposition') ?? '';
		const match = disposition.match(/filename="?([^"]+)"?/);
		return match ? match[1] : auditTrailFilename(new Date());
	}

	/**
	 * Exports the currently filtered audit view as CSV. The page URL already
	 * carries the active filters + sort; strip pagination so the export covers
	 * the whole filtered set, not just the visible page.
	 */
	async function handleExport(): Promise<void> {
		if (isExporting) return;
		isExporting = true;
		try {
			const params = new SvelteURLSearchParams(page.url.searchParams);
			params.delete('page');
			params.delete('page_size');
			params.delete('pageSize');

			const res = await fetch(`/audit-logs/export?${params.toString()}`, {
				headers: { accept: 'text/csv' }
			});
			if (!res.ok) throw new Error(`Export failed (${res.status})`);

			const truncated = res.headers.get('x-audit-truncated') === 'true';
			const filename = filenameFrom(res);
			const blob = await res.blob();
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement('a');
			anchor.href = url;
			anchor.download = filename;
			anchor.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);

			if (truncated) {
				toast.warning(
					'Audit trail exported, but truncated at 10,000 rows. Narrow the filters for the full set.'
				);
			} else {
				toast.success('Audit trail exported successfully.');
			}
		} catch (err) {
			console.error('Audit trail export failed:', err);
			toast.error('Failed to export the audit trail. Please try again.');
		} finally {
			isExporting = false;
		}
	}
</script>

<Button variant="outline" size="sm" class="gap-2" disabled={isExporting} onclick={handleExport}>
	{#if isExporting}
		<Spinner class="size-4" />
		Exporting…
	{:else}
		<IconFileTypeCsv data-icon="inline-start" />
		Export CSV
	{/if}
</Button>
