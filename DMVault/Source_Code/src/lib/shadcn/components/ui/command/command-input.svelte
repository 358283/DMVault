<script lang="ts">
	import { Command as CommandPrimitive } from 'bits-ui';
	import { IconSearch } from '@tabler/icons-svelte';
	import { cn } from '$lib/shadcn/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		value = $bindable(''),
		...restProps
	}: CommandPrimitive.InputProps = $props();
</script>

<div data-slot="command-input-wrapper" class="p-1 pb-0">
	<div class="flex h-8 items-center gap-2 rounded-2xl bg-input/50 px-2.5">
		<IconSearch class="size-4 shrink-0 opacity-50" />
		<CommandPrimitive.Input
			bind:ref
			data-slot="command-input"
			class={cn(
				'flex h-8 w-full min-w-0 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
				className
			)}
			bind:value
			{...restProps}
		/>
	</div>
</div>
