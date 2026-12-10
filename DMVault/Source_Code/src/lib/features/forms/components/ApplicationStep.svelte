<script lang="ts">
	import type { FormsPageState } from '../../../../routes/(admin)/new-filing/page.svelte';
	import type { LookupEntry } from '$lib/features/applications/types';
	import { MAX_CONTACT_DETAILS, MAX_INVENTORS } from '../types';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { cn } from '$lib/shadcn/utils';
	import { guardPersonNameInput } from '$lib/utils/input-guards';
	import { IconPlus, IconX } from '@tabler/icons-svelte';

	interface Props {
		form: FormsPageState;
		inventionTypes: LookupEntry[];
		showErrors: boolean;
	}

	let { form, inventionTypes, showErrors }: Props = $props();

	const TITLE_MAX = 500;

	function fieldInvalid(id: string): boolean {
		return showErrors && form.currentIssues.some((issue) => issue.fieldId === id);
	}

	function selectType(id: number): void {
		form.application.typeOfInventionId = id;
	}

	// ─── Inventor names (first / middle / last in UI, "First Middle Last" stored)
	function splitName(full: string): { first: string; middle: string; last: string } {
		const parts = full.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return { first: '', middle: '', last: '' };
		if (parts.length === 1) return { first: parts[0], middle: '', last: '' };
		if (parts.length === 2) return { first: parts[0], middle: '', last: parts[1] };
		return {
			first: parts[0],
			middle: parts.slice(1, -1).join(' '),
			last: parts[parts.length - 1]
		};
	}

	function joinName(first: string, middle: string, last: string): string {
		return [first, middle, last]
			.map((p) => p.trim())
			.filter(Boolean)
			.join(' ');
	}

	function updateInventorPart(
		index: number,
		part: 'first' | 'middle' | 'last',
		value: string
	): void {
		const current = splitName(form.application.inventorNames[index] ?? '');
		current[part] = value;
		form.application.inventorNames[index] = joinName(current.first, current.middle, current.last);
	}

	function addInventor(): void {
		if (form.application.inventorNames.length >= MAX_INVENTORS) return;
		form.application.inventorNames = [...form.application.inventorNames, ''];
	}

	function removeInventor(index: number): void {
		form.application.inventorNames = form.application.inventorNames.filter((_, i) => i !== index);
	}

	function addContactDetail(): void {
		if (form.application.contactDetails.length >= MAX_CONTACT_DETAILS) return;
		form.application.contactDetails = [...form.application.contactDetails, ''];
	}

	function removeContactDetail(index: number): void {
		form.application.contactDetails = form.application.contactDetails.filter((_, i) => i !== index);
	}
</script>

<div class="space-y-6">
	<!-- Title of invention -->
	<div class="space-y-1.5">
		<div class="flex items-baseline justify-between gap-3">
			<Label for="title_of_invention">
				Title of Invention <span class="text-destructive">*</span>
			</Label>
			<span
				class="text-xs tabular-nums {form.application.titleOfInvention.length > TITLE_MAX
					? 'font-medium text-destructive'
					: 'text-muted-foreground'}"
				aria-live="polite"
			>
				{form.application.titleOfInvention.length} / {TITLE_MAX} characters
			</span>
		</div>
		<Input
			id="title_of_invention"
			bind:value={form.application.titleOfInvention}
			placeholder="e.g. Portable Water Filtration Device"
			maxlength={TITLE_MAX}
			aria-invalid={fieldInvalid('title_of_invention') || undefined}
		/>
		<p class="text-xs text-muted-foreground">
			Provide a concise, technically descriptive title for official patent office publishing.
		</p>
		{#if fieldInvalid('title_of_invention')}
			<p class="text-xs text-destructive">Title of invention is required.</p>
		{/if}
	</div>

	<!-- Type of invention as selectable cards -->
	<div class="space-y-2">
		<Label id="type_of_invention_label">
			Invention / Intellectual Property Type <span class="text-destructive">*</span>
		</Label>
		<div
			role="radiogroup"
			aria-labelledby="type_of_invention_label"
			class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
		>
			{#each inventionTypes as type (type.id)}
				{@const active = form.application.typeOfInventionId === type.id}
				<button
					type="button"
					role="radio"
					aria-checked={active}
					onclick={() => selectType(type.id)}
					class={cn(
						'group relative flex cursor-pointer flex-col gap-2 rounded-xl border p-4 text-left transition-all',
						active
							? 'border-primary bg-primary/5 ring-1 ring-primary/40'
							: 'border-border hover:border-foreground/30 hover:bg-accent/40'
					)}
				>
					<span class="flex items-start justify-between gap-2">
						<span class={cn('text-sm font-semibold', active ? 'text-primary' : 'text-foreground')}>
							{type.name}
						</span>
						<span
							class={cn(
								'mt-0.5 size-2.5 shrink-0 rounded-full transition-colors',
								active ? 'bg-primary' : 'bg-muted-foreground/20 group-hover:bg-muted-foreground/40'
							)}
							aria-hidden="true"
						></span>
					</span>
					{#if type.description}
						<span class="text-xs leading-relaxed text-muted-foreground">
							{type.description}
						</span>
					{/if}
					{#if type.tag}
						<span class="mt-auto pt-1">
							<span
								class="inline-flex items-center rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground"
							>
								{type.tag}
							</span>
						</span>
					{/if}
				</button>
			{/each}
		</div>
		<!-- keep the original anchor id so validation scroll/focus still works -->
		<span id="type_of_invention_id" class="sr-only" tabindex="-1"></span>
		{#if fieldInvalid('type_of_invention_id')}
			<p class="text-xs text-destructive">Type of invention is required.</p>
		{/if}
	</div>

	<!-- Remarks -->
	<div class="space-y-1.5">
		<Label for="remarks">Remarks</Label>
		<Textarea
			id="remarks"
			bind:value={form.application.remarks}
			placeholder="Additional remarks, deadlines, or context for the assigned team…"
			rows={3}
			maxlength={5000}
		/>
	</div>

	<!-- Inventor Names -->
	<div id="inventor_names" class="scroll-mt-24 space-y-3">
		<div class="flex items-center justify-between">
			<div>
				<span class="text-sm font-medium text-foreground">Inventor Names</span>
				<p class="text-xs text-muted-foreground">List every inventor to be named on the filing.</p>
			</div>
			<Button type="button" variant="outline" size="sm" onclick={addInventor}>
				<IconPlus data-icon="inline-start" /> Add Inventor
			</Button>
		</div>
		{#if form.application.inventorNames.length === 0}
			<p
				class="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground"
			>
				No inventors added yet. You can also capture them later on the application page.
			</p>
		{/if}
		<!-- eslint-disable-next-line @typescript-eslint/no-unused-vars -->
		{#each form.application.inventorNames as _, i (i)}
			{@const parts = splitName(form.application.inventorNames[i])}
			<div class="flex items-start gap-2">
				<div class="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
					<Input
						value={parts.first}
						oninput={(e) => updateInventorPart(i, 'first', guardPersonNameInput(e))}
						placeholder="First name"
						aria-label="Inventor {i + 1} first name"
					/>
					<Input
						value={parts.middle}
						oninput={(e) => updateInventorPart(i, 'middle', guardPersonNameInput(e))}
						placeholder="Middle name"
						aria-label="Inventor {i + 1} middle name"
					/>
					<Input
						value={parts.last}
						oninput={(e) => updateInventorPart(i, 'last', guardPersonNameInput(e))}
						placeholder="Last name"
						aria-label="Inventor {i + 1} last name"
					/>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					onclick={() => removeInventor(i)}
					aria-label="Remove inventor {i + 1}"
				>
					<IconX class="size-4" />
				</Button>
			</div>
		{/each}
	</div>

	<!-- Contact Details -->
	<div id="contact_details" class="scroll-mt-24 space-y-3">
		<div class="flex items-center justify-between">
			<div>
				<span class="text-sm font-medium text-foreground">Contact Details</span>
				<p class="text-xs text-muted-foreground">
					Extra channels for coordinating with the client (optional).
				</p>
			</div>
			<Button type="button" variant="outline" size="sm" onclick={addContactDetail}>
				<IconPlus data-icon="inline-start" /> Add Contact
			</Button>
		</div>
		<!-- eslint-disable-next-line @typescript-eslint/no-unused-vars -->
		{#each form.application.contactDetails as _, i (i)}
			<div class="flex items-center gap-2">
				<Input
					bind:value={form.application.contactDetails[i]}
					placeholder="Email, phone number, or other contact info"
					aria-label="Contact detail {i + 1}"
				/>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					onclick={() => removeContactDetail(i)}
					aria-label="Remove contact detail {i + 1}"
				>
					<IconX class="size-4" />
				</Button>
			</div>
		{/each}
	</div>
</div>
