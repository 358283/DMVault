<script lang="ts">
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import { IconAlertCircle } from '@tabler/icons-svelte';
	import type { FieldIssue } from '../types';

	interface Props {
		issues: FieldIssue[];
		title?: string;
	}

	let { issues, title = 'Please complete the following before continuing:' }: Props = $props();

	function focusField(fieldId: string): void {
		const el = document.getElementById(fieldId);
		if (!el) return;
		el.scrollIntoView({ behavior: 'smooth', block: 'center' });
		el.focus({ preventScroll: true });
	}
</script>

{#if issues.length > 0}
	<Alert.Root variant="destructive" class="mb-6">
		<IconAlertCircle class="size-4" />
		<Alert.Title>Incomplete required fields</Alert.Title>
		<Alert.Description>
			<p class="mb-1.5">{title}</p>
			<ul class="list-inside list-disc space-y-0.5">
				{#each issues as issue (issue.fieldId + issue.label)}
					<li>
						<button
							type="button"
							class="underline decoration-current/50 underline-offset-2 transition-colors hover:decoration-current"
							onclick={() => focusField(issue.fieldId)}
						>
							{issue.label}
						</button>
					</li>
				{/each}
			</ul>
		</Alert.Description>
	</Alert.Root>
{/if}
