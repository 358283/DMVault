<script lang="ts">
	import { page } from '$app/state';
	import { cn } from '$lib/shadcn/utils.js';

	interface Tab {
		href: string;
		label: string;
		exact?: boolean;
	}

	interface Props {
		basePath: string;
		showPermissions: boolean;
	}

	let { basePath, showPermissions }: Props = $props();

	const tabs = $derived<Tab[]>([
		{ href: basePath, label: 'Overview', exact: true },
		...(showPermissions ? [{ href: `${basePath}/permissions`, label: 'Permissions & Roles' }] : []),
		{ href: `${basePath}/cases`, label: 'Assigned Client Cases' },
		{ href: `${basePath}/activity`, label: 'Activity & Audit Log' }
	]);

	function isActive(tab: Tab): boolean {
		const pathname = page.url.pathname;
		return tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
	}
</script>

<!-- Route tabs: real links (deep-linkable, middle-click friendly, back-button safe) -->
<nav aria-label="User profile sections" class="-mb-px flex gap-1 overflow-x-auto border-b">
	{#each tabs as tab (tab.href)}
		{@const active = isActive(tab)}
		<a
			href={tab.href}
			aria-current={active ? 'page' : undefined}
			class={cn(
				'relative border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
				active
					? 'border-primary text-foreground'
					: 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
			)}
		>
			{tab.label}
		</a>
	{/each}
</nav>
