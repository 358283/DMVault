import { isSecurityEvent } from '$lib/features/account/helpers';
import type { UserActivityEntry } from '$lib/features/users/types';

/** Companion state for /account/settings, tab + activity-feed filter. */
export class AccountSettingsPageState {
	tab = $state<'security' | 'sessions'>('security');
	activityFilter = $state<'all' | 'security'>('all');
	/** Snapshot of the loaded feed; the filter is derived off this. */
	activity = $state.raw<UserActivityEntry[]>([]);

	constructor(activity: UserActivityEntry[]) {
		this.activity = activity;
	}

	filteredActivity = $derived(
		this.activityFilter === 'security'
			? this.activity.filter((e) => isSecurityEvent(e.event_type))
			: this.activity
	);

	/** Re-sync after invalidation (e.g. an audited action just ran). */
	syncActivity(next: UserActivityEntry[]): void {
		this.activity = next;
	}
}
