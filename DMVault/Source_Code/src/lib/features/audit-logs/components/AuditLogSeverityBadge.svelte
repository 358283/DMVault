<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import type { AuditLogSeverity } from '../types';

	interface Props {
		severity: AuditLogSeverity;
	}

	const { severity }: Props = $props();

	const config = $derived.by(() => {
		switch (severity) {
			case 'danger':
				return { variant: 'destructive' as const, label: 'Danger', class: '' };
			case 'warning':
				return {
					variant: 'default' as const,
					label: 'Warning',
					class: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/25'
				};
			case 'notice':
				return {
					variant: 'default' as const,
					label: 'Notice',
					class: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
				};
			default:
				return { variant: 'secondary' as const, label: 'Neutral', class: '' };
		}
	});
</script>

<Badge variant={config.variant} class={config.class}>
	{config.label}
</Badge>
