<script lang="ts">
	import { Input } from '$lib/shadcn/components/ui/input';
	import { formatTin } from '$lib/utils/tin';

	/**
	 * TIN input with automatic 000-000-000-000 masking. Hyphens are inserted
	 * as the user types; non-digit characters are stripped. The bound value
	 * always holds the masked form.
	 */
	interface Props {
		value?: string;
		id?: string;
		name?: string;
		disabled?: boolean;
		required?: boolean;
		class?: string;
		placeholder?: string;
		'aria-invalid'?: boolean | undefined;
	}

	let {
		value = $bindable(''),
		id,
		name,
		disabled = false,
		required = false,
		class: className,
		placeholder = '000-000-000-000',
		'aria-invalid': ariaInvalid
	}: Props = $props();

	function handleInput(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		value = formatTin(input.value);
	}
</script>

<Input
	{id}
	{name}
	{value}
	{disabled}
	{required}
	{placeholder}
	class={className}
	aria-invalid={ariaInvalid}
	oninput={handleInput}
	inputmode="numeric"
	autocomplete="off"
	maxlength={15}
/>
