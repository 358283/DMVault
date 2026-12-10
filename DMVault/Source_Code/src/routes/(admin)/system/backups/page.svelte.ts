import { goto } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import { isScheduleDirty } from '$lib/features/backups/helpers';
import type {
	BackupFrequency,
	BackupSchedule,
	BackupScheduleFields
} from '$lib/features/backups/types';

/**
 * Companion state for /system/backups, the schedule draft with dirty
 * tracking (re-baselined after every accepted save, re-synced from fresh
 * load data) plus the restore confirmation dialog target.
 */
export class BackupsPageState {
	/** Last-saved schedule (dirty-tracking baseline; re-seeded by `syncFrom`). */
	private saved: BackupScheduleFields = {
		frequency: 'daily',
		day_of_week: 1,
		day_of_month: 1,
		enabled: true
	};

	frequency = $state<BackupFrequency>('daily');
	dayOfWeek = $state(1);
	dayOfMonth = $state(1);
	enabled = $state(true);

	restoreOpen = $state(false);
	restoreTarget = $state('');

	constructor(schedule: BackupSchedule) {
		this.syncFrom(schedule);
	}

	/**
	 * Applies a server row to both the draft and the dirty-tracking baseline,
	 * so the card can never display values that diverge from what the server
	 * actually holds.
	 */
	syncFrom(schedule: BackupSchedule): void {
		this.saved = {
			frequency: schedule.frequency,
			day_of_week: schedule.day_of_week,
			day_of_month: schedule.day_of_month,
			enabled: schedule.enabled
		};
		this.frequency = schedule.frequency;
		this.dayOfWeek = schedule.day_of_week;
		this.dayOfMonth = schedule.day_of_month;
		this.enabled = schedule.enabled;
	}

	/** Live draft - the next-run preview reacts to every edit before saving. */
	draft = $derived<BackupScheduleFields>({
		frequency: this.frequency,
		day_of_week: this.dayOfWeek,
		day_of_month: this.dayOfMonth,
		enabled: this.enabled
	});

	scheduleDirty = $derived(isScheduleDirty(this.saved, this.draft));

	/** Re-baselines the saved snapshot after the server accepts the form. */
	markScheduleSaved(): void {
		this.saved = { ...this.draft };
	}

	requestRestore(folder: string): void {
		this.restoreTarget = folder;
		this.restoreOpen = true;
	}

	closeRestore(): void {
		this.restoreOpen = false;
	}

	/** Navigates the history table to a 1-based page; the server load re-queries. */
	goToPage(target: number): void {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		if (target <= 1) params.delete('page');
		else params.set('page', String(target));
		goto(`/system/backups?${params.toString()}`, { keepFocus: true, noScroll: true });
	}
}
