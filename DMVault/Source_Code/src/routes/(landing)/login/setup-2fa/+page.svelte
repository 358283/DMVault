<script lang="ts">
	import { enhance } from '$app/forms';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import * as Field from '$lib/shadcn/components/ui/field';
	import * as InputOTP from '$lib/shadcn/components/ui/input-otp';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconAlertCircle, IconCheck, IconCopy, IconShieldCheck } from '@tabler/icons-svelte';
	import QRCode from 'qrcode';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let code = $state('');
	let isSubmitting = $state(false);
	let errorMessage = $state('');
	let qrDataUrl = $state('');
	let secretCopied = $state(false);

	// Generate QR code data URL from the TOTP URI
	$effect(() => {
		if (data.qrCodeUri) {
			QRCode.toDataURL(data.qrCodeUri, { width: 200, margin: 2 }).then((url) => {
				qrDataUrl = url;
			});
		}
	});

	function copySecret(): void {
		navigator.clipboard.writeText(data.secret);
		secretCopied = true;
		setTimeout(() => (secretCopied = false), 2000);
	}
</script>

<div
	class="flex min-h-[calc(100svh-4rem)] w-full flex-col items-center justify-center gap-6 bg-muted/40 p-6 md:p-10"
>
	<div class="flex w-full max-w-3xl flex-col gap-8">
		<div class="flex w-full flex-col items-center gap-2 text-center">
			<IconShieldCheck class="size-8 text-primary" />
			<h1 class="text-2xl font-bold tracking-tight">Set Up Two-Factor Authentication</h1>
			<p class="max-w-md text-sm text-muted-foreground">
				Scan the QR code below with your authenticator app (e.g., Google Authenticator, Authy), then
				enter the 6-digit code to activate 2FA.
			</p>
		</div>

		<div class="grid w-full grid-cols-1 items-start gap-8 md:grid-cols-2">
			<!-- Left Column: Verification Form -->
			<div class="order-last flex w-full flex-col gap-6 md:order-first md:pt-6">
				{#if errorMessage}
					<Alert.Root variant="destructive">
						<IconAlertCircle />
						<Alert.Description>{errorMessage}</Alert.Description>
					</Alert.Root>
				{/if}

				<form
					method="POST"
					action="?/verify"
					use:enhance={() => {
						isSubmitting = true;
						errorMessage = '';
						return async ({ result, update }) => {
							isSubmitting = false;
							if (result.type === 'failure') {
								errorMessage = (result.data as { error?: string })?.error ?? 'Verification failed.';
							}
							update();
						};
					}}
				>
					<Field.Group>
						<input type="hidden" name="factorId" value={data.factorId} />

						<Field.Field>
							<Field.Label for="totp_code" class="mx-auto">Verification Code</Field.Label>
							<InputOTP.Root
								maxlength={6}
								id="totp_code"
								name="code"
								bind:value={code}
								disabled={isSubmitting}
								class="justify-center gap-4"
							>
								{#snippet children({ cells })}
									<InputOTP.Group
										class="gap-2.5 *:data-[slot=input-otp-slot]:h-16 *:data-[slot=input-otp-slot]:w-12 *:data-[slot=input-otp-slot]:rounded-md *:data-[slot=input-otp-slot]:border *:data-[slot=input-otp-slot]:text-xl"
									>
										{#each cells.slice(0, 3) as cell (cell)}
											<InputOTP.Slot {cell} />
										{/each}
									</InputOTP.Group>
									<InputOTP.Separator />
									<InputOTP.Group
										class="gap-2.5 *:data-[slot=input-otp-slot]:h-16 *:data-[slot=input-otp-slot]:w-12 *:data-[slot=input-otp-slot]:rounded-md *:data-[slot=input-otp-slot]:border *:data-[slot=input-otp-slot]:text-xl"
									>
										{#each cells.slice(3, 6) as cell (cell)}
											<InputOTP.Slot {cell} />
										{/each}
									</InputOTP.Group>
								{/snippet}
							</InputOTP.Root>
						</Field.Field>

						<Field.Field>
							<Button
								type="submit"
								disabled={isSubmitting || code.length !== 6}
								class="w-full"
								size="lg"
							>
								{#if isSubmitting}
									<Spinner data-icon="inline-start" />
									Verifying...
								{:else}
									Activate 2FA
								{/if}
							</Button>
						</Field.Field>
					</Field.Group>
				</form>
			</div>

			<!-- Right Column: QR Code Display -->
			<div
				class="order-first flex w-full flex-col items-center gap-4 rounded-lg border border-border bg-muted/40 p-6 md:order-last"
			>
				{#if qrDataUrl}
					<img src={qrDataUrl} alt="2FA QR Code" class="rounded-md" />
				{:else}
					<div class="flex size-[200px] items-center justify-center">
						<Spinner class="size-8 text-muted-foreground" />
					</div>
				{/if}

				<!-- Manual secret -->
				<div class="w-full">
					<p class="mb-1 text-center text-xs text-muted-foreground">Or enter this key manually:</p>
					<div class="flex items-center gap-2">
						<code
							class="flex-1 truncate rounded border border-border bg-card px-2 py-1 text-center font-mono text-xs tracking-wider"
						>
							{data.secret}
						</code>
						<button
							type="button"
							onclick={copySecret}
							class="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
							aria-label="Copy secret"
						>
							{#if secretCopied}
								<IconCheck class="size-4 text-green-500" />
							{:else}
								<IconCopy class="size-4" />
							{/if}
						</button>
					</div>
				</div>
			</div>
		</div>
	</div>
</div>
