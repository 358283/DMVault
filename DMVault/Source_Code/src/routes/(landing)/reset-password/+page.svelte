<script lang="ts">
	import { enhance } from '$app/forms';
	import ResetPasswordForm from '$lib/features/auth/components/ResetPasswordForm.svelte';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import * as Field from '$lib/shadcn/components/ui/field';
	import * as InputOTP from '$lib/shadcn/components/ui/input-otp';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconAlertCircle, IconShieldCheck } from '@tabler/icons-svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let code = $state('');
	let isSubmitting = $state(false);
	let mfaError = $state('');
</script>

<div
	class="flex min-h-[calc(100svh-4rem)] w-full flex-col items-center justify-center gap-6 bg-muted/40 p-6 md:p-10"
>
	<div class="w-full max-w-sm">
		{#if data.mfaRequired}
			<!-- Recovery sessions are AAL1 - elevate to AAL2 before the password
			     update is allowed (Supabase MFA requirement). -->
			<div class="flex w-full max-w-sm flex-col gap-6">
				<div class="flex flex-col items-center gap-2 text-center">
					<IconShieldCheck class="size-8 text-primary" />
					<h1 class="text-2xl font-bold tracking-tight">Two-Factor Verification</h1>
					<p class="text-sm text-muted-foreground">
						Enter the 6-digit code from your authenticator app to continue resetting your password.
					</p>
				</div>

				{#if mfaError}
					<Alert.Root variant="destructive">
						<IconAlertCircle />
						<Alert.Description>{mfaError}</Alert.Description>
					</Alert.Root>
				{/if}

				<form
					method="POST"
					action="?/verifyMfa"
					use:enhance={() => {
						isSubmitting = true;
						mfaError = '';
						return async ({ result, update }) => {
							isSubmitting = false;
							if (result.type === 'failure') {
								code = '';
								mfaError =
									(result.data as { mfaError?: string })?.mfaError ?? 'Verification failed.';
							}
							// On success the reload flips mfaRequired and shows the password form.
							update();
						};
					}}
				>
					<Field.Group>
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
									Verify & Continue
								{/if}
							</Button>
						</Field.Field>
					</Field.Group>
				</form>
			</div>
		{:else}
			<ResetPasswordForm
				form={data.form}
				hasRecoveryKey={data.hasRecoveryKey}
				recoveryData={data.recoveryData}
			/>
		{/if}
	</div>
</div>
