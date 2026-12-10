<script lang="ts">
	import { tick } from 'svelte';
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import * as Command from '$lib/shadcn/components/ui/command';
	import * as Avatar from '$lib/shadcn/components/ui/avatar';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconChevronDown } from '@tabler/icons-svelte';
	import { fuzzyFilter } from '$lib/utils/fuzzy';
	import { formatFullName } from '$lib/utils/formatter';
	import type { KeyDirectoryEntry } from '../types';

	interface Props {
		/** Shareable recipients (self already removed by the caller). */
		users: KeyDirectoryEntry[];
		value: string[];
		/** Files in the current share scope, used for "Has Access" annotations. */
		fileIds: string[];
		/** Existing grants per file; null when unknown (no annotations). */
		accessByFile: Map<string, Set<string>> | null;
		loading?: boolean;
		error?: string | null;
		disabled?: boolean;
		id?: string;
		placeholder?: string;
		onRetry?: () => void;
		/** Fired whenever the selection changes (dialog clears its inline error). */
		onchange?: () => void;
	}

	let {
		users,
		value = $bindable([]),
		fileIds,
		accessByFile,
		loading = false,
		error = null,
		disabled = false,
		id,
		placeholder = 'Select recipients…',
		onRetry,
		onchange
	}: Props = $props();

	let open = $state(false);
	let query = $state('');
	let inputEl = $state<HTMLInputElement | null>(null);

	const filtered = $derived(fuzzyFilter(users, query, (user) => [displayName(user), user.role]));
	const selectedUsers = $derived(
		value
			.map((userId) => users.find((user) => user.user_id === userId))
			.filter((user): user is KeyDirectoryEntry => Boolean(user))
	);

	function displayName(user: KeyDirectoryEntry): string {
		return (
			formatFullName(user.first_name, user.middle_name, user.last_name) || `${user.role} member`
		);
	}

	function initials(user: KeyDirectoryEntry): string {
		const first = user.first_name?.[0] ?? '';
		const last = user.last_name?.[0] ?? '';
		return (first + last || user.role[0] || '?').toUpperCase();
	}

	function grantedCount(userId: string): number {
		if (!accessByFile || fileIds.length === 0) return 0;
		let count = 0;
		for (const fileId of fileIds) {
			if (accessByFile.get(fileId)?.has(userId)) count++;
		}
		return count;
	}

	function hasAllAccess(userId: string): boolean {
		return fileIds.length > 0 && grantedCount(userId) === fileIds.length;
	}

	function handleOpenChange(next: boolean): void {
		open = next;
		query = '';
		if (next) void tick().then(() => inputEl?.focus());
	}

	function toggle(user: KeyDirectoryEntry): void {
		if (hasAllAccess(user.user_id)) return;
		const selected = value.includes(user.user_id);
		value = selected ? value.filter((id) => id !== user.user_id) : [...value, user.user_id];
		onchange?.();
	}

	function clear(): void {
		value = [];
		onchange?.();
	}

	const unavailable = $derived(loading || Boolean(error));
</script>

<div class="flex flex-col gap-2">
	<Popover.Root bind:open onOpenChange={handleOpenChange}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<button
					{...props}
					{id}
					type="button"
					role="combobox"
					aria-haspopup="listbox"
					aria-expanded={open}
					disabled={disabled || unavailable}
					class="flex min-h-8 w-full items-center justify-between gap-1.5 rounded-2xl border border-transparent bg-input/50 px-2.5 py-1 text-sm whitespace-nowrap transition-[color,box-shadow] duration-200 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-expanded:bg-muted"
				>
					<span class="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-left">
						{#if loading}
							<span class="text-muted-foreground">Loading recipients…</span>
						{:else if selectedUsers.length === 0}
							<span class="truncate text-muted-foreground">{placeholder}</span>
						{:else}
							{#each selectedUsers.slice(0, 2) as user (user.user_id)}
								<Badge variant="secondary" class="max-w-40">
									<span class="truncate">{displayName(user)}</span>
								</Badge>
							{/each}
							{#if selectedUsers.length > 2}
								<Badge variant="outline">+{selectedUsers.length - 2} more</Badge>
							{/if}
						{/if}
					</span>
					{#if loading}
						<Spinner class="size-4" />
					{:else}
						<IconChevronDown class="size-4 shrink-0 text-muted-foreground" />
					{/if}
				</button>
			{/snippet}
		</Popover.Trigger>

		<Popover.Content class="w-(--bits-popover-anchor-width) p-0" align="start">
			<Command.Root shouldFilter={false}>
				<Command.Input
					bind:ref={inputEl}
					bind:value={query}
					placeholder="Search name or role…"
					aria-label="Search recipients"
				/>
				<Command.List>
					{#if filtered.length === 0}
						<p class="px-3 py-6 text-center text-sm text-muted-foreground">
							No recipients match your search.
						</p>
					{:else}
						<Command.Group heading="Recipients">
							{#each filtered as user (user.user_id)}
								{@const granted = grantedCount(user.user_id)}
								{@const all = hasAllAccess(user.user_id)}
								{@const selected = value.includes(user.user_id)}
								<Command.Item
									value={displayName(user)}
									disabled={all}
									data-checked={selected}
									onSelect={() => toggle(user)}
									class="min-h-10"
								>
									<Avatar.Root class="size-7">
										<Avatar.Fallback class="text-[10px] font-medium">
											{initials(user)}
										</Avatar.Fallback>
									</Avatar.Root>
									<span class="flex min-w-0 flex-1 flex-col">
										<span class="truncate text-sm font-medium">{displayName(user)}</span>
										<span class="truncate text-xs text-muted-foreground">{user.role}</span>
									</span>
									{#if all}
										<Badge variant="outline">Has Access</Badge>
									{:else if granted > 0}
										<Badge variant="secondary" class="tabular-nums">
											Access {granted}/{fileIds.length}
										</Badge>
									{/if}
								</Command.Item>
							{/each}
						</Command.Group>
					{/if}
				</Command.List>
				<div class="flex items-center justify-between gap-2 border-t border-border/60 px-2 py-1.5">
					<span class="text-xs text-muted-foreground">{value.length} selected</span>
					<Button
						type="button"
						variant="ghost"
						size="xs"
						disabled={value.length === 0}
						onclick={clear}
					>
						Clear
					</Button>
				</div>
			</Command.Root>
		</Popover.Content>
	</Popover.Root>

	{#if error}
		<div
			class="flex items-center justify-between gap-2 rounded-2xl bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
		>
			<span>{error}</span>
			{#if onRetry}
				<Button type="button" variant="outline" size="xs" onclick={onRetry}>Retry</Button>
			{/if}
		</div>
	{/if}
</div>
