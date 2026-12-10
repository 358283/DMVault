<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconEye } from '@tabler/icons-svelte';
	import { formatCurrency, formatDate } from '$lib/utils/formatter';
	import { getReceiptDisplayNumber, type InvoicePayment } from '../types';

	interface Props {
		payments: InvoicePayment[];
		/** Opens the proof lightbox for the given payment. */
		onViewProof: (payment: InvoicePayment) => void;
	}

	let { payments, onViewProof }: Props = $props();
</script>

{#if payments.length > 0}
	<Card.Root>
		<Card.Header>
			<Card.Title class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
				Payment History
			</Card.Title>
		</Card.Header>
		<Card.Content class="space-y-3">
			{#each payments as payment (payment.payment_id)}
				<div class="space-y-1 rounded-md border p-3">
					<div class="flex items-center justify-between">
						<span class="font-mono text-xs font-medium"
							>{getReceiptDisplayNumber(payment) ?? 'N/A'}</span
						>
						<Badge variant="outline" class="text-xs">{payment.payment_method}</Badge>
					</div>
					<div class="flex items-center justify-between text-sm">
						<span class="text-muted-foreground">{formatDate(payment.payment_date)}</span>
						<span class="font-medium text-emerald-600 dark:text-emerald-400">
							{formatCurrency(payment.amount)}
						</span>
					</div>
					{#if payment.ewt_amount > 0}
						<p class="text-xs text-amber-600 dark:text-amber-400">
							EWT: {formatCurrency(payment.ewt_amount)} ({((payment.ewt_rate ?? 0) * 100).toFixed(
								0
							)}%)
						</p>
					{/if}
					{#if payment.user_profiles}
						<p class="text-xs text-muted-foreground">
							Recorded by {[payment.user_profiles.first_name, payment.user_profiles.last_name]
								.filter(Boolean)
								.join(' ')}
						</p>
					{:else if payment.recorded_by_name}
						<p class="text-xs text-muted-foreground">
							Recorded by {payment.recorded_by_name}
						</p>
					{/if}
					{#if payment.notes}
						<p class="text-xs break-words text-muted-foreground italic">{payment.notes}</p>
					{/if}
					{#if payment.proof_image_path}
						<div class="mt-2 flex justify-start">
							<Button
								variant="outline"
								size="sm"
								class="h-7 gap-1 px-2 text-xs"
								onclick={() => onViewProof(payment)}
							>
								<IconEye class="size-3" />
								View Proof
							</Button>
						</div>
					{/if}
				</div>
			{/each}
		</Card.Content>
	</Card.Root>
{/if}
