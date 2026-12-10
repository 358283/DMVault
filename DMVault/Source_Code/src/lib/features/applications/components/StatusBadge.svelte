<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { getStatusHsl } from '../status-styles';
	import type { ApplicationStatus } from '../types';

	interface Props {
		status: ApplicationStatus;
		class?: string;
	}

	let { status, class: className }: Props = $props();

	const hsl = $derived(getStatusHsl(status));
</script>

<!-- Dynamic HSL: tinted surface + full-strength label, readable in both themes -->
<Badge
	variant="outline"
	class={['font-medium whitespace-nowrap', className]}
	style="background-color: hsl({hsl} / 0.12); color: hsl({hsl}); border-color: hsl({hsl} / 0.3);"
>
	{status}
</Badge>
