<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { IconBan } from '@tabler/icons-svelte';
</script>

<svelte:head>
	<title>IP Blocked · DMVault</title>
</svelte:head>

<div class="flex min-h-svh items-center justify-center p-6">
	<Card.Root class="w-full max-w-md">
		<Card.Header class="items-center justify-items-center text-center">
			<div
				class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive"
			>
				<IconBan class="size-6" />
			</div>
			<Card.Title class="text-xl">This IP is blocked</Card.Title>
			<Card.Description>
				Access to DMVault is not available from this network. Contact your administrator if you
				believe this is a mistake.
			</Card.Description>
		</Card.Header>
	</Card.Root>
</div>
