<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import * as Field from '$lib/shadcn/components/ui/field';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconArrowLeft, IconMailCheck } from '@tabler/icons-svelte';
	import { EMAIL_MAX_LENGTH, type ForgotPasswordFormData } from '../types';

	let { form: validated }: { form: SuperValidated<ForgotPasswordFormData> } = $props();

	let emailSent = $state(false);

	const { form, errors, enhance, submitting } = superForm(
		untrack(() => validated),
		{
			onResult: ({ result }) => {
				// The action always returns success (enumeration-safe by design).
				if (result.type === 'success') emailSent = true;
			}
		}
	);
</script>

<div class="mx-auto flex w-full max-w-sm flex-col gap-6">
	{#if emailSent}
		<!-- Success State -->
		<div class="flex flex-col items-center gap-4 text-center">
			<div class="flex size-12 items-center justify-center rounded-lg bg-primary/10">
				<IconMailCheck class="size-6 text-primary" />
			</div>
			<div class="space-y-2">
				<h1 class="text-2xl font-bold tracking-tight">Check your email</h1>
				<p class="text-sm text-balance text-muted-foreground">
					If an account exists for <span class="font-medium text-foreground">{$form.email}</span>,
					we've sent a password reset link. Please check your inbox and spam folder.
				</p>
			</div>
			<a
				href="/login"
				class="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
			>
				<IconArrowLeft class="size-4" />
				Back to login
			</a>
		</div>
	{:else}
		<!-- Request Form -->
		<form method="POST" action="?/forgotPassword" use:enhance>
			<Field.Group>
				<div class="flex flex-col items-center gap-2 text-center">
					<h1 class="text-2xl font-bold tracking-tight">Forgot your password?</h1>
					<p class="text-sm text-balance text-muted-foreground">
						Enter your email address and we'll send you a link to reset your password.
					</p>
				</div>

				<Field.Field data-invalid={$errors.email ? true : undefined}>
					<Field.Label for="email">Email</Field.Label>
					<Input
						type="email"
						name="email"
						id="email"
						bind:value={$form.email}
						placeholder="m@example.com"
						maxlength={EMAIL_MAX_LENGTH}
						autocomplete="email"
						aria-invalid={$errors.email ? true : undefined}
					/>
					{#if $errors.email}
						<Field.Error>{$errors.email[0]}</Field.Error>
					{/if}
				</Field.Field>

				<Field.Field>
					<Button type="submit" disabled={$submitting || !$form.email} class="w-full">
						{#if $submitting}
							<Spinner data-icon="inline-start" />
							Sending reset link...
						{:else}
							Send Reset Link
						{/if}
					</Button>
				</Field.Field>

				<div class="text-center">
					<a
						href="/login"
						class="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
					>
						<IconArrowLeft class="size-4" />
						Back to login
					</a>
				</div>
			</Field.Group>
		</form>
	{/if}
</div>
