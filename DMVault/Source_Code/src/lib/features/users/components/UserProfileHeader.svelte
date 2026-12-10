<script lang="ts">
	import type { UserProfileDetail } from '../types';
	import { getUserDisplayName } from '../types';
	import UserStatusBadge from './UserStatusBadge.svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import {
		IconCalendar,
		IconKey,
		IconMail,
		IconPhone,
		IconShield,
		IconUser
	} from '@tabler/icons-svelte';
	import { formatDate } from '$lib/utils/formatter';

	interface Props {
		user: UserProfileDetail;
	}

	let { user }: Props = $props();

	const displayName = $derived(getUserDisplayName(user));
</script>

<div class="rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
	<!-- Top Info Header -->
	<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex items-start gap-4">
			<div
				class="flex size-14 shrink-0 items-center justify-center rounded-xl border bg-muted text-foreground shadow-xs"
			>
				<IconUser class="size-7 text-primary" />
			</div>
			<div class="space-y-1.5">
				<div class="flex flex-wrap items-center gap-3">
					<h1 class="text-2xl font-bold tracking-tight text-foreground">{displayName}</h1>
					<UserStatusBadge {user} />
					<Badge variant="outline" class="font-medium">{user.role}</Badge>
				</div>
				<div class="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
					<span class="inline-flex items-center gap-1.5">
						<IconCalendar class="size-3.5 text-muted-foreground" />
						Account Created:
						<strong class="font-medium text-foreground">{formatDate(user.created_at)}</strong>
					</span>
					<span class="text-muted-foreground/40">•</span>
					<span class="inline-flex items-center gap-1.5">
						<IconKey class="size-3.5 text-muted-foreground" />
						Encryption Vault:
						<strong class="font-medium text-foreground">
							{user.has_secret ? 'Keys initialized' : 'Pending setup'}
						</strong>
					</span>
				</div>
			</div>
		</div>
	</div>

	<!-- 4 Quick Stats / Summary Pills -->
	<div class="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
		<!-- Email -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconMail class="size-3.5 text-muted-foreground" />
				<span>Email</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{user.email ?? 'N/A'}
			</p>
		</div>

		<!-- Contact Number -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconPhone class="size-3.5 text-muted-foreground" />
				<span>Contact Number</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{user.contact_number ?? 'N/A'}
			</p>
		</div>

		<!-- Role -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconShield class="size-3.5 text-muted-foreground" />
				<span>Role</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{user.role}
			</p>
		</div>

		<!-- Effective Grants -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<IconKey class="size-3.5 text-muted-foreground" />
				<span>Effective Grants</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{user.effective_permissions.length} permission{user.effective_permissions.length === 1
					? ''
					: 's'}
			</p>
		</div>
	</div>
</div>
