<script lang="ts">
	import { IconAlertTriangle, IconCircleCheck, IconClockExclamation } from '@tabler/icons-svelte';
	import { cn } from '$lib/shadcn/utils.js';
	import { formatDate } from '$lib/utils/formatter';
	import type { AtpValidity } from '../helpers';

	/**
	 * BIR Authority-to-Print validity indicator. An ATP is valid for 5 years
	 * from the date issued; the badge warns 180 days before lapse and turns
	 * red once expired. Renders nothing when no issue date is set.
	 */
	interface Props {
		validity: AtpValidity | null;
		class?: string;
	}

	let { validity, class: className }: Props = $props();
</script>

{#if validity}
	{#if validity.status === 'valid'}
		<span
			class={cn(
				'inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-emerald-600 dark:text-emerald-400',
				className
			)}
			title="BIR Authority to Print is valid for 5 years from the date issued"
		>
			<IconCircleCheck class="size-3.5" />
			ATP valid until {formatDate(validity.expiryDate)}
		</span>
	{:else if validity.status === 'expiring'}
		<span
			class={cn(
				'inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-amber-600 dark:text-amber-400',
				className
			)}
			title="Renew the Authority to Print before it lapses. Expired ATPs invalidate new official receipts"
		>
			<IconClockExclamation class="size-3.5" />
			ATP expires in {validity.daysRemaining} day{validity.daysRemaining === 1 ? '' : 's'}
		</span>
	{:else}
		<span
			class={cn(
				'inline-flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-red-600 dark:text-red-400',
				className
			)}
			title="This Authority to Print has lapsed. BIR requires renewal before issuing official invoices"
		>
			<IconAlertTriangle class="size-3.5" />
			ATP expired {formatDate(validity.expiryDate)}
		</span>
	{/if}
{/if}
