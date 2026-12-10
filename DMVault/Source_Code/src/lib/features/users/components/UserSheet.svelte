<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import UserStatusBadge from './UserStatusBadge.svelte';
	import { getUserDisplayName, type AdminUser } from '../types';
	import { formatDate } from '$lib/utils/formatter';
	import { IconArrowRight } from '@tabler/icons-svelte';

	interface Props {
		data: AdminUser | null;
		sheetOpen: boolean;
	}

	let { data, sheetOpen = $bindable(false) }: Props = $props();
</script>

<Sheet.Root bind:open={sheetOpen}>
	<Sheet.Content side="right" class="overflow-y-auto">
		{#if data === null}
			<Sheet.Header>
				<Sheet.Title class="sr-only">User Details</Sheet.Title>
			</Sheet.Header>
			<div class="flex h-full items-center justify-center">
				<p class="text-muted-foreground">No Data</p>
			</div>
		{:else}
			<Sheet.Header>
				<div class="flex flex-col gap-1.5">
					<Sheet.Title>{getUserDisplayName(data)}</Sheet.Title>
					<Sheet.Description class="flex items-center gap-2">
						<UserStatusBadge user={data} />
						<span class="text-xs">{data.email ?? 'No email'}</span>
					</Sheet.Description>
				</div>
			</Sheet.Header>

			<div class="flex flex-col gap-6 px-4 pb-8">
				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Personal Information
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">First Name</dt>
							<dd class="font-medium">{data.first_name ?? 'N/A'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Last Name</dt>
							<dd class="font-medium">{data.last_name ?? 'N/A'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Middle Name</dt>
							<dd class="font-medium">{data.middle_name ?? 'N/A'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Role</dt>
							<dd class="font-medium">
								<Badge variant="outline">{data.role}</Badge>
							</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Contact Details
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Email</dt>
							<dd class="font-medium break-all">{data.email ?? 'N/A'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Contact Number</dt>
							<dd class="font-medium">{data.contact_number ?? 'N/A'}</dd>
						</div>
						<div class="sm:col-span-2">
							<dt class="text-muted-foreground">Address</dt>
							<dd class="font-medium">{data.address ?? 'N/A'}</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Account
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Date Added</dt>
							<dd class="font-medium">{formatDate(data.created_at)}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Encryption Vault</dt>
							<dd class="font-medium">
								{data.has_secret ? 'Keys initialized' : 'Pending setup'}
							</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<Button
					variant="outline"
					size="sm"
					href="/users/{data.user_id}"
					class="w-full gap-2 text-xs font-medium"
				>
					Open Full Profile
					<IconArrowRight class="size-3.5" />
				</Button>
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
