<script lang="ts">
	import phoneFormats from '$lib/constants/phone_format.json';
	import { IconCheck, IconChevronDown, IconSearch } from '@tabler/icons-svelte';

	interface PhoneFormat {
		name: string;
		code: string;
		dial_code: string;
		mask: string;
		digits: number;
		formatted_length: number;
	}

	const countries: PhoneFormat[] = phoneFormats as PhoneFormat[];

	let {
		value = $bindable(''),
		dialCode = $bindable('+63'),
		id,
		required = false,
		invalid = false,
		disabled = false
	}: {
		value: string;
		dialCode: string;
		id?: string;
		required?: boolean;
		invalid?: boolean;
		disabled?: boolean;
	} = $props();

	let open = $state(false);
	let searchQuery = $state('');
	let flagFailed = $state(false);

	const defaultCountry = countries.find((c) => c.dial_code === '+63') ?? countries[0];
	let activeCountry = $state<PhoneFormat>(
		countries.find((c) => c.dial_code === dialCode) ?? defaultCountry
	);

	const filteredCountries = $derived(
		countries.filter(
			(c) =>
				c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
				c.dial_code.includes(searchQuery)
		)
	);

	function selectCountry(country: PhoneFormat) {
		activeCountry = country;
		dialCode = country.dial_code;
		value = '';
		open = false;
		searchQuery = '';
	}

	function formatPhone(raw: string, mask: string): string {
		const digits = raw.replace(/\D/g, '');
		let result = '';
		let di = 0;
		for (let i = 0; i < mask.length && di < digits.length; i++) {
			if (mask[i] === '#') {
				result += digits[di++];
			} else {
				result += mask[i];
			}
		}
		return result;
	}

	function onInput(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const formatted = formatPhone(input.value, activeCountry.mask);
		value = formatted;
		// Force the DOM value to stay in sync after formatting
		input.value = formatted;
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

<div class="relative flex w-full">
	<!-- Country selector trigger -->
	<button
		type="button"
		class="flex h-9 shrink-0 items-center gap-1.5 rounded-l-md border border-r-0 bg-transparent px-2.5 text-sm shadow-xs transition-colors outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50
			{invalid ? 'border-destructive' : 'border-input'}"
		onclick={() => {
			if (!disabled) open = !open;
		}}
		onkeydown={handleTriggerKeydown}
		aria-haspopup="listbox"
		aria-expanded={open}
		{disabled}
	>
		{#if !flagFailed}
			<img
				src="https://flagcdn.com/w20/{activeCountry.code.toLowerCase()}.png"
				width="20"
				height="15"
				alt={activeCountry.code}
				crossorigin="anonymous"
				class="rounded-[2px] object-cover"
				onerror={() => (flagFailed = true)}
			/>
		{:else}
			<span class="text-xs font-semibold text-muted-foreground">{activeCountry.code}</span>
		{/if}
		<span class="w-10 text-xs text-muted-foreground tabular-nums">{activeCountry.dial_code}</span>
		<IconChevronDown
			class="size-3.5 shrink-0 text-muted-foreground transition-transform {open
				? 'rotate-180'
				: ''}"
		/>
	</button>

	<!-- Phone number input -->
	<input
		{id}
		type="tel"
		placeholder={activeCountry.mask.replace(/#/g, '0')}
		maxlength={activeCountry.formatted_length}
		class="flex h-9 w-full min-w-0 rounded-r-md border bg-transparent px-3 py-1 text-sm shadow-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50
			{invalid ? 'border-destructive aria-invalid:ring-destructive/20' : 'border-input'}"
		{required}
		{disabled}
		{value}
		oninput={onInput}
		aria-invalid={invalid || undefined}
	/>

	<!-- Dropdown -->
	{#if open}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="absolute bottom-full left-0 z-[60] mb-1 flex max-h-72 w-full max-w-72 min-w-64 flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
			onkeydown={handleDropdownKeydown}
		>
			<div class="border-b border-border p-2">
				<div class="relative">
					<IconSearch
						class="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<input
						type="text"
						placeholder="Search country..."
						class="h-8 w-full rounded-sm border border-input bg-transparent pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring"
						bind:value={searchQuery}
					/>
				</div>
			</div>

			<ul class="max-h-60 overflow-y-auto py-1" role="listbox" aria-label="Select country">
				{#each filteredCountries as country (country.code)}
					<li role="option" aria-selected={activeCountry.code === country.code}>
						<button
							type="button"
							class="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-accent
								{activeCountry.code === country.code ? 'bg-accent' : ''}"
							onclick={() => selectCountry(country)}
						>
							{#if !flagFailed}
								<img
									src="https://flagcdn.com/w20/{country.code.toLowerCase()}.png"
									width="20"
									height="15"
									alt={country.code}
									crossorigin="anonymous"
									class="rounded-[2px] object-cover"
									onerror={() => (flagFailed = true)}
								/>
							{:else}
								<span class="text-xs font-semibold text-muted-foreground">{country.code}</span>
							{/if}
							<span class="w-10 shrink-0 text-muted-foreground tabular-nums"
								>{country.dial_code}</span
							>
							<span class="min-w-0 flex-1 truncate">{country.name}</span>
							{#if activeCountry.code === country.code}
								<IconCheck class="size-4 shrink-0 text-primary" />
							{/if}
						</button>
					</li>
				{/each}
				{#if filteredCountries.length === 0}
					<li class="px-3 py-4 text-center text-sm text-muted-foreground">No countries found</li>
				{/if}
			</ul>
		</div>

		<!-- Click-outside overlay -->
		<div class="fixed inset-0 z-40" role="presentation" onclick={() => (open = false)}></div>
	{/if}
</div>
