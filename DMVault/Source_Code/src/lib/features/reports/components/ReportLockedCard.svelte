<script lang="ts">
	import { IconLock } from '@tabler/icons-svelte';
	import * as Empty from '$lib/shadcn/components/ui/empty';

	interface Props {
		title: string;
		description: string;
	}

	let { title, description }: Props = $props();
</script>

<div class="rounded-lg border border-border/80 bg-card">
	<Empty.Root class="py-16">
		<Empty.Header>
			<Empty.Media variant="icon"><IconLock /></Empty.Media>
			<Empty.Title>{title}</Empty.Title>
			<Empty.Description>{description}</Empty.Description>
		</Empty.Header>
	</Empty.Root>
</div>
