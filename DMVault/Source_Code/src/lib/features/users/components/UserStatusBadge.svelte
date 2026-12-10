<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { getUserStatus, type AdminUser, type UserStatus } from '../types';

	interface Props {
		user: Pick<AdminUser, 'is_active' | 'has_secret'>;
	}

	let { user }: Props = $props();

	const status: UserStatus = $derived(getUserStatus(user));
</script>

{#if status === 'archived'}
	<Badge variant="secondary">Archived</Badge>
{:else if status === 'active'}
	<Badge class="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
		Active
	</Badge>
{:else}
	<Badge class="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
		Invited
	</Badge>
{/if}
