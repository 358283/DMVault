<script lang="ts">
	import nationalityData from '$lib/constants/nationality.json';
	import { IconCheck, IconChevronDown, IconSearch } from '@tabler/icons-svelte';

	interface Nationality {
		country: string;
		nationality: string;
		alpha2: string;
	}

	const nationalities: Nationality[] = nationalityData as Nationality[];

	let {
		value = $bindable(''),
		id,
		required = false,
		disabled = false,
		invalid = false
	}: {
		value: string;
		id?: string;
		required?: boolean;
		disabled?: boolean;
		invalid?: boolean;
	} = $props();

	let open = $state(false);
	let searchQuery = $state('');
	let flagFailed = $state(false);

	const activeNationality = $derived(
		nationalities.find(
			(n) =>
				n.nationality.toLowerCase() === value.toLowerCase() ||
				n.country.toLowerCase() === value.toLowerCase()
		)
	);

	const filteredNationalities = $derived(
		nationalities.filter(
			(n) =>
				n.nationality.toLowerCase().includes(searchQuery.toLowerCase()) ||
				n.country.toLowerCase().includes(searchQuery.toLowerCase())
		)
	);

	function selectNationality(n: Nationality) {
		value = n.nationality;
		open = false;
		searchQuery = '';
	}

	function handleDropdownKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
	}

	function handleTriggerKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			if (!disabled) open = !open;
		}
	}
</script>

<div class="relative w-full">
	<!-- Trigger button -->
	<button
		{id}
		type="button"
		class="flex h-9 w-full items-center justify-between rounded-md border bg-transparent px-3 py-1 text-sm shadow-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50
			{invalid ? 'border-destructive' : 'border-input'}"
		onclick={() => {
			if (!disabled) open = !open;
		}}
		onkeydown={handleTriggerKeydown}
		aria-haspopup="listbox"
		aria-expanded={open}
		{disabled}
	>
		<div class="flex min-w-0 items-center gap-2">
			{#if activeNationality}
				{#if !flagFailed}
					<img
						src="https://flagcdn.com/w20/{activeNationality.alpha2.toLowerCase()}.png"
						width="20"
						height="15"
						alt={activeNationality.alpha2}
						crossorigin="anonymous"
						class="rounded-[2px] object-cover"
						onerror={() => (flagFailed = true)}
					/>
				{:else}
					<span class="text-xs font-semibold text-muted-foreground">{activeNationality.alpha2}</span
					>
				{/if}
				<span class="truncate">{activeNationality.nationality}</span>
			{:else}
				<span class="text-muted-foreground">{value || 'Select nationality...'}</span>
			{/if}
		</div>
		<IconChevronDown
			class="size-4 shrink-0 text-muted-foreground transition-transform {open ? 'rotate-180' : ''}"
		/>
	</button>

	<!-- Hidden input for form validation -->
	<input type="hidden" {required} {value} />

	<!-- Dropdown list -->
	{#if open}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="absolute bottom-full left-0 z-[60] mb-1 flex max-h-80 w-full flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
			onkeydown={handleDropdownKeydown}
		>
			<div class="shrink-0 border-b border-border p-2">
				<div class="relative">
					<IconSearch
						class="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<input
						type="text"
						placeholder="Search nationality..."
						class="h-8 w-full rounded-sm border border-input bg-transparent pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring"
						bind:value={searchQuery}
					/>
				</div>
			</div>

			<ul class="max-h-60 overflow-y-auto py-1" role="listbox" aria-label="Select nationality">
				{#each filteredNationalities as n (n.alpha2)}
					<li role="option" aria-selected={value === n.nationality}>
						<button
							type="button"
							class="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-accent
								{value === n.nationality ? 'bg-accent' : ''}"
							onclick={() => selectNationality(n)}
						>
							{#if !flagFailed}
								<img
									src="https://flagcdn.com/w20/{n.alpha2.toLowerCase()}.png"
									width="20"
									height="15"
									alt={n.alpha2}
									crossorigin="anonymous"
									class="rounded-[2px] object-cover"
									onerror={() => (flagFailed = true)}
								/>
							{:else}
								<span class="text-xs font-semibold text-muted-foreground">{n.alpha2}</span>
							{/if}
							<span class="min-w-0 flex-1 truncate">{n.nationality} ({n.country})</span>
							{#if value === n.nationality}
								<IconCheck class="size-4 shrink-0 text-primary" />
							{/if}
						</button>
					</li>
				{/each}
				{#if filteredNationalities.length === 0}
					<li class="px-3 py-4 text-center text-sm text-muted-foreground">
						No nationalities found
					</li>
				{/if}
			</ul>
		</div>

		<!-- Click-outside overlay -->
		<div class="fixed inset-0 z-40" role="presentation" onclick={() => (open = false)}></div>
	{/if}
</div>
