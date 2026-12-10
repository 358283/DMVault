<script lang="ts">
	import { Input } from '$lib/shadcn/components/ui/input';
	import { cn } from '$lib/shadcn/utils.js';
	import { IconSearch } from '@tabler/icons-svelte';
	import type { PermissionCatalogItem } from '../types';

	interface Props {
		search: string;
		category: string;
		catalog: PermissionCatalogItem[];
	}

	let { search = $bindable(''), category = $bindable(''), catalog }: Props = $props();

	const categories = $derived.by(() => {
		// Catalog is tiny (~30 rows), a plain two-pass count beats a Map here.
		const names = [...new Set(catalog.map((p) => p.category))];
		return names.map((name) => ({
			name,
			count: catalog.filter((p) => p.category === name).length
		}));
	});
</script>

<div class="flex flex-col gap-2">
	<div class="relative w-full sm:max-w-xs">
		<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
		<Input
			bind:value={search}
			type="search"
			placeholder="Search permissions…"
			class="pl-9"
			aria-label="Search permissions"
		/>
	</div>
	<div class="flex flex-wrap items-center gap-1.5">
		<button
			type="button"
			class={cn(
				'rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
				category === 'all'
					? 'border-primary/20 bg-primary/10 text-primary'
					: 'border-border text-muted-foreground hover:bg-muted'
			)}
			onclick={() => (category = 'all')}
		>
			All
			<span class="ml-1 opacity-70">{catalog.length}</span>
		</button>
		{#each categories as cat (cat.name)}
			<button
				type="button"
				class={cn(
					'rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
					category === cat.name
						? 'border-primary/20 bg-primary/10 text-primary'
						: 'border-border text-muted-foreground hover:bg-muted'
				)}
				onclick={() => (category = cat.name)}
			>
				{cat.name}
				<span class="ml-1 opacity-70">{cat.count}</span>
			</button>
		{/each}
	</div>
</div>
