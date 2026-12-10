<script lang="ts">
	import * as Pagination from '$lib/shadcn/components/ui/pagination';

	interface Props {
		page: number;
		pageCount: number;
		totalCount: number;
		pageSize: number;
		itemLabel?: string;
		itemLabelPlural?: string;
		/** Called with the 1-based page number to navigate to */
		onNavigate: (page: number) => void;
	}

	let {
		page,
		pageCount,
		totalCount,
		pageSize,
		itemLabel = 'application',
		itemLabelPlural = 'applications',
		onNavigate
	}: Props = $props();
</script>

{#if totalCount > 0}
	<div class="flex w-full flex-wrap items-center justify-between gap-3">
		<p class="text-sm text-muted-foreground">
			Page {page} of {pageCount} · {totalCount}
			{totalCount === 1 ? itemLabel : itemLabelPlural}
		</p>
		<Pagination.Root
			count={totalCount}
			perPage={pageSize}
			{page}
			siblingCount={1}
			class="mx-0 w-auto justify-end"
			onPageChange={(p: number) => onNavigate(p)}
		>
			{#snippet children({ pages, currentPage })}
				<Pagination.Content>
					<Pagination.Item>
						<Pagination.Previous />
					</Pagination.Item>
					{#each pages as p (p.key)}
						<Pagination.Item>
							{#if p.type === 'ellipsis'}
								<Pagination.Ellipsis />
							{:else}
								<Pagination.Link page={p} isActive={currentPage === p.value} />
							{/if}
						</Pagination.Item>
					{/each}
					<Pagination.Item>
						<Pagination.Next />
					</Pagination.Item>
				</Pagination.Content>
			{/snippet}
		</Pagination.Root>
	</div>
{/if}
