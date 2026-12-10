<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import QRCode from 'qrcode';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Field from '$lib/shadcn/components/ui/field';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import * as InputOTP from '$lib/shadcn/components/ui/input-otp';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertCircle,
		IconCheck,
		IconCopy,
		IconRefresh,
		IconShieldCheck
	} from '@tabler/icons-svelte';

	interface Props {
		/** ISO date the current verified TOTP factor was enrolled (guaranteed by AAL2 guard). */
		enrolledAt: string | null;
	}

	let { enrolledAt }: Props = $props();

	let phase = $state<'idle' | 'enrolling'>('idle');
	let qrDataUrl = $state('');
	let secret = $state('');
	let factorId = $state('');
	let code = $state('');
	let enrolling = $state(false);
	let verifying = $state(false);
	let errorMessage = $state('');
	let secretCopied = $state(false);

	const enrolledLabel = $derived(
		enrolledAt
			? new Date(enrolledAt).toLocaleDateString('en-US', {
					month: 'short',
					day: 'numeric',
					year: 'numeric'
				})
			: null
	);

	function resetFlow(): void {
		phase = 'idle';
		qrDataUrl = '';
		secret = '';
		factorId = '';
		code = '';
		errorMessage = '';
	}

	async function copySecret(): Promise<void> {
		try {
			await navigator.clipboard.writeText(secret);
			secretCopied = true;
			setTimeout(() => (secretCopied = false), 2000);
		} catch {
			toast.error('Failed to copy the secret key.');
		}
	}
</script>

<Card.Root>
	<Card.Header>
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
				<IconShieldCheck class="size-5 text-primary" />
			</div>
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-center gap-2">
					<Card.Title>Two-Factor Authentication</Card.Title>
					<Badge
						variant="outline"
						class="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
					>
						<IconShieldCheck class="size-3" />
						Enabled
					</Badge>
				</div>
				<Card.Description>
					Your account is protected with an authenticator app{enrolledLabel
						? ` - enrolled ${enrolledLabel}`
						: ''}.
				</Card.Description>
			</div>
		</div>
	</Card.Header>

	<Card.Content class="space-y-4">
		{#if phase === 'idle'}
			<p class="text-sm text-muted-foreground">
				Lost or replaced your phone? Re-enroll a new authenticator device. Your current device stops
				working once the new one is confirmed.
			</p>

			{#if errorMessage}
				<Alert.Root variant="destructive">
					<IconAlertCircle />
					<Alert.Description>{errorMessage}</Alert.Description>
				</Alert.Root>
			{/if}

			<form
				method="POST"
				action="?/enrollMfa"
				use:enhance={() => {
					enrolling = true;
					errorMessage = '';
					return async ({ result, update }) => {
						enrolling = false;
						if (result.type === 'success') {
							const data = result.data as
								| { enrollData?: { factorId: string; qrCodeUri: string; secret: string } }
								| undefined;
							if (data?.enrollData) {
								factorId = data.enrollData.factorId;
								secret = data.enrollData.secret;
								qrDataUrl = await QRCode.toDataURL(data.enrollData.qrCodeUri, {
									width: 180,
									margin: 2
								});
								phase = 'enrolling';
							} else {
								errorMessage = 'Failed to start re-enrollment. Please try again.';
							}
						} else if (result.type === 'failure') {
							errorMessage =
								(result.data as { error?: string } | undefined)?.error ??
								'Failed to start re-enrollment.';
						}
						await update();
					};
				}}
			>
				<Button type="submit" variant="outline" size="sm" class="gap-2" disabled={enrolling}>
					{#if enrolling}
						<Spinner data-icon="inline-start" />
						Preparing…
					{:else}
						<IconRefresh class="size-4" />
						Change Authenticator Device
					{/if}
				</Button>
			</form>
		{:else}
			<div class="flex flex-col items-center gap-4 rounded-lg border border-border bg-muted/40 p-4">
				{#if qrDataUrl}
					<img src={qrDataUrl} alt="2FA QR Code" class="rounded-md" />
				{:else}
					<div class="flex size-[180px] items-center justify-center">
						<Spinner class="size-8 text-muted-foreground" />
					</div>
				{/if}

				<div class="w-full">
					<p class="mb-1 text-center text-xs text-muted-foreground">Or enter this key manually:</p>
					<div class="flex items-center gap-2">
						<code
							class="flex-1 truncate rounded border border-border bg-card px-2 py-1 text-center font-mono text-xs tracking-wider"
						>
							{secret}
						</code>
						<button
							type="button"
							onclick={copySecret}
							class="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
							aria-label="Copy secret"
						>
							{#if secretCopied}
								<IconCheck class="size-4 text-emerald-500" />
							{:else}
								<IconCopy class="size-4" />
							{/if}
						</button>
					</div>
				</div>
			</div>

			{#if errorMessage}
				<Alert.Root variant="destructive">
					<IconAlertCircle />
					<Alert.Description>{errorMessage}</Alert.Description>
				</Alert.Root>
			{/if}

			<form
				method="POST"
				action="?/verifyMfa"
				use:enhance={() => {
					verifying = true;
					errorMessage = '';
					return async ({ result, update }) => {
						verifying = false;
						if (result.type === 'success') {
							toast.success('Authenticator device changed.', {
								description: 'Your previous device no longer works.'
							});
							resetFlow();
						} else if (result.type === 'failure') {
							errorMessage =
								(result.data as { error?: string } | undefined)?.error ?? 'Verification failed.';
						}
						await update();
					};
				}}
			>
				<input type="hidden" name="factorId" value={factorId} />

				<Field.Group>
					<Field.Field>
						<Field.Label class="justify-center">Verification Code</Field.Label>
						<InputOTP.Root
							maxlength={6}
							name="code"
							bind:value={code}
							disabled={verifying}
							class="justify-center"
						>
							{#snippet children({ cells })}
								<InputOTP.Group class="gap-2">
									{#each cells as cell (cell)}
										<InputOTP.Slot {cell} />
									{/each}
								</InputOTP.Group>
							{/snippet}
						</InputOTP.Root>
					</Field.Field>

					<div class="flex justify-center gap-2">
						<Button type="submit" size="sm" disabled={verifying || code.length !== 6}>
							{#if verifying}
								<Spinner data-icon="inline-start" />
								Verifying…
							{:else}
								Confirm New Device
							{/if}
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onclick={resetFlow}
							disabled={verifying}
						>
							Cancel
						</Button>
					</div>
				</Field.Group>
			</form>
		{/if}
	</Card.Content>
</Card.Root>
