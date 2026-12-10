<script lang="ts">
	import { deserialize } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { toast } from 'svelte-sonner';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import * as Collapsible from '$lib/shadcn/components/ui/collapsible';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertCircle,
		IconArrowRight,
		IconCheck,
		IconChevronDown,
		IconFileCheck,
		IconInfoCircle,
		IconLock,
		IconPaperclip,
		IconUpload,
		IconX
	} from '@tabler/icons-svelte';
	import StatusBadge from './StatusBadge.svelte';
	import type { ApplicationStatus, IpApplication } from '../types';
	import {
		evaluateDocumentRequirements,
		getOfficeActionHint,
		getStatusDocumentRequirements,
		isForwardStatusTransition,
		type DocumentRequirement,
		type ExistingApplicationFile
	} from '../status-requirements';
	import {
		FILE_ACCEPT_ATTR,
		MAX_FILE_SIZE_BYTES,
		type FileCategory
	} from '$lib/features/files/types';
	import {
		buildUploadNotificationMessage,
		fileNotAllowedError,
		fileSizeLimitError,
		isAllowedFileMetadata,
		resolveTeamNotificationRecipients,
		resolveTeamRecipients
	} from '$lib/features/files/vault';
	import { fetchKeyDirectory, resolveShareActor } from '$lib/features/files/crypto/share';
	import { uploadEncryptedFile } from '$lib/features/files/crypto/upload';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import { notifyUser } from '$lib/services/notification-client';
	import { formatBytes } from '$lib/utils/formatter';

	type StatusApplicationContext = Pick<
		IpApplication,
		| 'application_id'
		| 'title_of_invention'
		| 'status'
		| 'team_assigned'
		| 'type_of_invention'
		| 'type_of_office_action'
	>;

	interface Props {
		open: boolean;
		application: StatusApplicationContext;
		targetStatus: ApplicationStatus | null;
		existingFiles: ExistingApplicationFile[];
		canUploadFiles: boolean;
		formAction?: string;
		invalidateKey: string;
	}

	let {
		open = $bindable(false),
		application,
		targetStatus,
		existingFiles,
		canUploadFiles,
		formAction = '?/updateStatus',
		invalidateKey
	}: Props = $props();

	let stagedBySlot = new SvelteMap<string, File[]>();
	let submitting = $state(false);
	let progressText = $state('');
	let errorMessage = $state<string | null>(null);
	let optionalOpenOverride = $state<boolean | null>(null);

	const inventionTypeName = $derived(application.type_of_invention?.name ?? null);
	const officeActionName = $derived(application.type_of_office_action?.name ?? null);
	const officeActionHint = $derived(getOfficeActionHint(officeActionName));

	const isForward = $derived(
		targetStatus !== null && isForwardStatusTransition(application.status, targetStatus)
	);

	const summary = $derived(
		targetStatus ? getStatusDocumentRequirements(targetStatus, inventionTypeName) : null
	);

	const stagedCategories = $derived.by(() => {
		const categories = new SvelteSet<FileCategory>();
		if (!summary) return categories;
		for (const item of [...summary.required, ...summary.optional]) {
			if ((stagedBySlot.get(item.id)?.length ?? 0) > 0) {
				categories.add(item.category);
			}
		}
		return categories;
	});

	const evaluation = $derived(
		targetStatus
			? evaluateDocumentRequirements({
					currentStatus: application.status,
					targetStatus,
					inventionTypeName,
					existingFiles,
					stagedCategories
				})
			: null
	);

	const optionalSlots = $derived.by(() => {
		if (!summary) return [];
		return isForward ? summary.optional : [...summary.required, ...summary.optional];
	});

	const optionalOpen = $derived(
		optionalOpenOverride ?? (!isForward || (summary?.required.length ?? 0) === 0)
	);

	const totalStagedCount = $derived.by(() => {
		let count = 0;
		for (const files of stagedBySlot.values()) count += files.length;
		return count;
	});

	const needsUploadButForbidden = $derived(
		evaluation !== null && evaluation.enforced && evaluation.missing.length > 0 && !canUploadFiles
	);

	const canSubmit = $derived(
		!submitting &&
			targetStatus !== null &&
			targetStatus !== application.status &&
			(evaluation?.satisfied ?? false) &&
			!(totalStagedCount > 0 && !canUploadFiles)
	);

	function resetState(): void {
		stagedBySlot.clear();
		submitting = false;
		progressText = '';
		errorMessage = null;
		optionalOpenOverride = null;
	}

	function handleOpenChange(isOpen: boolean): void {
		if (submitting && !isOpen) return;
		open = isOpen;
		if (!isOpen) resetState();
	}

	function handleSlotFilesSelected(slot: DocumentRequirement, event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const picked = input.files ? [...input.files] : [];
		input.value = '';
		if (picked.length === 0) return;

		const current = stagedBySlot.get(slot.id) ?? [];
		const accepted: File[] = [];
		for (const file of picked) {
			if (!isAllowedFileMetadata(file)) {
				toast.error(fileNotAllowedError(file.name));
				continue;
			}
			if (file.size > MAX_FILE_SIZE_BYTES) {
				toast.error(`"${file.name}" — ${fileSizeLimitError()}`);
				continue;
			}
			const duplicate = current.some(
				(existing) => existing.name === file.name && existing.size === file.size
			);
			if (!duplicate) accepted.push(file);
		}

		if (accepted.length > 0) {
			stagedBySlot.set(slot.id, [...current, ...accepted]);
			errorMessage = null;
		}
	}

	function removeStagedFile(slotId: string, index: number): void {
		const current = stagedBySlot.get(slotId) ?? [];
		const next = current.filter((_, i) => i !== index);
		if (next.length === 0) stagedBySlot.delete(slotId);
		else stagedBySlot.set(slotId, next);
	}

	async function notifyTeam(
		supabase: ReturnType<typeof createBrowserSupabaseClient>,
		directory: Awaited<ReturnType<typeof fetchKeyDirectory>>,
		currentUserId: string,
		uploadedNames: string[]
	): Promise<void> {
		try {
			const teamRecipients = resolveTeamNotificationRecipients(
				directory,
				application.team_assigned,
				currentUserId
			);
			if (teamRecipients.length === 0) return;

			const actor = await resolveShareActor(supabase);
			const message = buildUploadNotificationMessage(
				actor.name,
				application.title_of_invention,
				uploadedNames
			);
			for (const recipient of teamRecipients) {
				await notifyUser(supabase, recipient.user_id, {
					actorId: actor.id,
					title: uploadedNames.length === 1 ? 'New File Uploaded' : 'New Files Uploaded',
					message,
					link: `/application/${application.application_id}`
				});
			}
		} catch (err) {
			console.error('Failed to send upload notifications:', err);
		}
	}

	async function handleConfirm(): Promise<void> {
		if (!canSubmit || !targetStatus || !summary) return;
		submitting = true;
		errorMessage = null;

		const allSlots = [...summary.required, ...summary.optional];
		const uploadQueue: Array<{ slotId: string; file: File; category: FileCategory }> = [];
		for (const slot of allSlots) {
			for (const file of stagedBySlot.get(slot.id) ?? []) {
				uploadQueue.push({ slotId: slot.id, file, category: slot.category });
			}
		}

		let uploadedCount = 0;
		const uploadedNames: string[] = [];

		try {
			if (uploadQueue.length > 0) {
				const supabase = createBrowserSupabaseClient();
				const currentUserId = page.data.user?.id ?? '';
				progressText = 'Resolving encryption recipients…';
				const directory = await fetchKeyDirectory(supabase);
				const recipients = resolveTeamRecipients(
					directory,
					application.team_assigned,
					currentUserId
				);

				if (recipients.length === 0) {
					errorMessage =
						'Your account has no encryption keys configured. Ask an administrator to set up your vault keys before uploading.';
					toast.error(errorMessage);
					return;
				}

				for (const [index, item] of uploadQueue.entries()) {
					progressText = `Encrypting & uploading ${index + 1}/${uploadQueue.length}…`;
					const result = await uploadEncryptedFile({
						supabase,
						applicationId: application.application_id,
						file: item.file,
						recipients,
						uploaderId: currentUserId,
						category: item.category
					});

					if (!result.success) {
						errorMessage = `Failed to upload "${item.file.name}": ${result.error}`;
						toast.error(errorMessage);
						if (uploadedCount > 0) {
							await invalidate(invalidateKey);
						}
						return;
					}

					uploadedCount++;
					uploadedNames.push(item.file.name);

					const remaining = (stagedBySlot.get(item.slotId) ?? []).filter((f) => f !== item.file);
					if (remaining.length === 0) stagedBySlot.delete(item.slotId);
					else stagedBySlot.set(item.slotId, remaining);
				}

				await notifyTeam(supabase, directory, currentUserId, uploadedNames);
			}

			progressText = 'Updating status…';
			const fd = new FormData();
			fd.set('application_id', application.application_id);
			fd.set('status', targetStatus);
			fd.set('uploaded_count', String(uploadedCount));

			const response = await fetch(formAction, { method: 'POST', body: fd });
			const result = deserialize(await response.text());

			if (result.type === 'success') {
				const message =
					(result.data?.message as string | undefined) ?? `Status updated to "${targetStatus}".`;
				toast.success(
					uploadedCount > 0
						? `${message} (${uploadedCount} encrypted file${uploadedCount === 1 ? '' : 's'} attached)`
						: message
				);
				open = false;
				resetState();
				await invalidate(invalidateKey);
			} else if (result.type === 'failure') {
				const message =
					(result.data?.formError as string | undefined) ?? 'Failed to update the status.';
				errorMessage = message;
				toast.error(message);
				if (uploadedCount > 0) {
					await invalidate(invalidateKey);
				}
			} else {
				errorMessage = 'An unexpected error occurred while updating the status.';
				toast.error(errorMessage);
			}
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Status update failed.';
			toast.error(errorMessage);
		} finally {
			submitting = false;
			progressText = '';
		}
	}
</script>

{#snippet requirementSlotCard(slot: DocumentRequirement, isRequiredSlot: boolean)}
	{@const existingMatches = evaluation?.fulfilledByExisting[slot.id] ?? []}
	{@const stagedFiles = stagedBySlot.get(slot.id) ?? []}
	{@const isSatisfied = existingMatches.length > 0 || stagedFiles.length > 0}
	<div class="flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 text-sm">
		<div class="flex flex-wrap items-start justify-between gap-2">
			<div class="flex min-w-0 flex-1 flex-col gap-1">
				<div class="flex flex-wrap items-center gap-1.5">
					<span class="font-medium text-foreground">{slot.label}</span>
					<Badge variant="outline" class="text-[11px] font-normal">{slot.category}</Badge>
					{#if isRequiredSlot}
						{#if existingMatches.length > 0}
							<Badge
								variant="outline"
								class="gap-1 border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-700 dark:text-emerald-300"
							>
								<IconCheck class="size-3" /> On file
							</Badge>
						{:else if stagedFiles.length > 0}
							<Badge
								variant="outline"
								class="gap-1 border-primary/30 bg-primary/10 text-[11px] text-primary"
							>
								<IconFileCheck class="size-3" /> Ready to upload
							</Badge>
						{:else}
							<Badge
								variant="outline"
								class="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300"
							>
								Required
							</Badge>
						{/if}
					{:else if existingMatches.length > 0}
						<Badge variant="secondary" class="gap-1 text-[11px]">
							<IconCheck class="size-3" /> On file
						</Badge>
					{/if}
				</div>
				<p class="text-xs text-muted-foreground">{slot.description}</p>
			</div>

			<div class="shrink-0">
				<Button
					type="button"
					variant={isRequiredSlot && !isSatisfied ? 'default' : 'outline'}
					size="sm"
					disabled={!canUploadFiles || submitting}
					onclick={(e) => {
						const input = e.currentTarget.nextElementSibling as HTMLInputElement | null;
						input?.click();
					}}
				>
					<IconUpload data-icon="inline-start" />
					{stagedFiles.length > 0 || existingMatches.length > 0 ? 'Add File' : 'Attach File'}
				</Button>
				<input
					type="file"
					multiple
					accept={FILE_ACCEPT_ATTR}
					class="hidden"
					disabled={!canUploadFiles || submitting}
					onchange={(e) => handleSlotFilesSelected(slot, e)}
					aria-label="Attach {slot.label}"
				/>
			</div>
		</div>

		{#if existingMatches.length > 0}
			<div class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
				<IconFileCheck class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
				<span>In vault:</span>
				{#each existingMatches as existing (existing.file_id)}
					<Badge variant="secondary" class="max-w-52 truncate font-normal">
						{existing.file_name}
					</Badge>
				{/each}
			</div>
		{/if}

		{#if stagedFiles.length > 0}
			<div class="flex flex-col gap-1.5">
				{#each stagedFiles as file, idx (`${file.name}-${file.size}-${idx}`)}
					<div
						class="flex items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-2.5 py-1.5 text-xs"
					>
						<div class="flex min-w-0 items-center gap-2">
							<IconPaperclip class="size-3.5 shrink-0 text-primary" />
							<span class="truncate font-medium text-foreground">{file.name}</span>
							<span class="shrink-0 text-muted-foreground">{formatBytes(file.size)}</span>
						</div>
						<Button
							type="button"
							variant="ghost"
							size="icon-xs"
							disabled={submitting}
							onclick={() => removeStagedFile(slot.id, idx)}
							aria-label="Remove {file.name}"
						>
							<IconX class="size-3.5" />
						</Button>
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Update Application Status</Dialog.Title>
			<Dialog.Description class="flex flex-wrap items-center gap-2 pt-1">
				<span class="truncate font-medium text-foreground">{application.title_of_invention}</span>
				{#if inventionTypeName}
					<Badge variant="secondary" class="text-xs">{inventionTypeName}</Badge>
				{/if}
			</Dialog.Description>
		</Dialog.Header>

		{#if targetStatus && summary}
			<div class="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-1">
				<div class="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 px-3.5 py-2.5">
					<span class="text-xs font-medium text-muted-foreground">Transition:</span>
					<StatusBadge status={application.status} />
					<IconArrowRight class="size-3.5 text-muted-foreground" />
					<StatusBadge status={targetStatus} />
				</div>

				{#if !isForward}
					<Alert.Root>
						<IconInfoCircle />
						<Alert.Title>Backward status transition</Alert.Title>
						<Alert.Description>
							Moving back to an earlier stage does not block on required documents. You can still
							attach supporting files below if needed.
						</Alert.Description>
					</Alert.Root>
				{/if}

				{#if officeActionName}
					<Alert.Root>
						<IconInfoCircle />
						<Alert.Title>Office Action: {officeActionName}</Alert.Title>
						{#if officeActionHint}
							<Alert.Description>{officeActionHint}</Alert.Description>
						{/if}
					</Alert.Root>
				{/if}

				{#if isForward}
					<div class="flex flex-col gap-2.5">
						<div class="flex items-center justify-between gap-2">
							<h4 class="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
								Required Supporting Documents
							</h4>
							{#if summary.required.length > 0 && evaluation}
								<span class="text-xs text-muted-foreground">
									{summary.required.length - evaluation.missing.length} of {summary.required.length}
									satisfied
								</span>
							{/if}
						</div>

						{#if summary.required.length === 0}
							<Alert.Root>
								<IconCheck />
								<Alert.Title>No mandatory documents required</Alert.Title>
								<Alert.Description>
									{summary.note ??
										'You can update to this status directly or attach optional files.'}
								</Alert.Description>
							</Alert.Root>
						{:else}
							<div class="flex flex-col gap-2.5">
								{#each summary.required as slot (slot.id)}
									{@render requirementSlotCard(slot, true)}
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				{#if optionalSlots.length > 0}
					<Separator />
					<Collapsible.Root
						open={optionalOpen}
						onOpenChange={(next) => (optionalOpenOverride = next)}
					>
						<Collapsible.Trigger
							type="button"
							class="flex w-full items-center justify-between rounded-lg px-1 py-1 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase transition-colors hover:text-foreground"
						>
							<span>
								{isForward
									? `Optional Supporting Documents (${optionalSlots.length})`
									: `Supporting Documents — Optional on Rollback (${optionalSlots.length})`}
							</span>
							<IconChevronDown
								class="size-4 transition-transform {optionalOpen ? 'rotate-180' : ''}"
							/>
						</Collapsible.Trigger>
						<Collapsible.Content class="mt-2.5 flex flex-col gap-2.5">
							{#each optionalSlots as slot (slot.id)}
								{@render requirementSlotCard(slot, false)}
							{/each}
						</Collapsible.Content>
					</Collapsible.Root>
				{/if}

				{#if summary.relatedOfficeActions.length > 0}
					<p class="text-[11px] text-muted-foreground">
						Typical IPOPHL office actions at {targetStatus}:
						{summary.relatedOfficeActions.join(', ')}.
					</p>
				{/if}

				{#if needsUploadButForbidden}
					<Alert.Root variant="destructive">
						<IconAlertCircle />
						<Alert.Title>Upload permission required</Alert.Title>
						<Alert.Description>
							This status requires supporting documents that are not in the vault yet, and your
							account lacks the <code>files.upload</code> permission.
						</Alert.Description>
					</Alert.Root>
				{/if}

				{#if errorMessage}
					<Alert.Root variant="destructive">
						<IconAlertCircle />
						<Alert.Title>Unable to complete update</Alert.Title>
						<Alert.Description>{errorMessage}</Alert.Description>
					</Alert.Root>
				{/if}
			</div>
		{/if}

		<Dialog.Footer class="flex-wrap items-center justify-between gap-2 sm:justify-between">
			<span class="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
				<IconLock class="size-3.5" />
				Files are encrypted in your browser before upload
			</span>
			<div class="flex items-center gap-2">
				<Button
					type="button"
					variant="outline"
					disabled={submitting}
					onclick={() => handleOpenChange(false)}
				>
					Cancel
				</Button>
				<Button type="button" disabled={!canSubmit} onclick={handleConfirm}>
					{#if submitting}
						<Spinner data-icon="inline-start" />
						{progressText || 'Saving…'}
					{:else if totalStagedCount > 0}
						Upload & Update Status
					{:else}
						Confirm Status Update
					{/if}
				</Button>
			</div>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
