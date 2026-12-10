<script lang="ts">
	import dmvLogo from '$lib/assets/dmv-logo.svg';

	interface Props {
		companyName: string;
		subtitle: string;
		periodLabel: string;
		generatedAt: string;
	}

	let { companyName, subtitle, periodLabel, generatedAt }: Props = $props();
</script>

<div class="flex items-start justify-between gap-4 border-b-2 border-primary/20 pb-4">
	<div class="flex min-w-0 items-center gap-3">
		<img src={dmvLogo} alt="DMV Logo" class="h-11 w-auto shrink-0" />
		<div class="min-w-0">
			<h2 class="truncate font-heading text-lg font-bold tracking-tight text-foreground">
				{companyName}
			</h2>
			<p class="text-xs text-muted-foreground">{subtitle}</p>
		</div>
	</div>
	<div class="shrink-0 text-right">
		<p class="text-base font-semibold text-foreground sm:text-lg">{periodLabel}</p>
		<p class="text-xs text-muted-foreground">Generated: {generatedAt}</p>
	</div>
</div>
