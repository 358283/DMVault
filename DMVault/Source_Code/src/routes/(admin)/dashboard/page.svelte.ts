import { invalidate } from '$app/navigation';
import { SvelteDate } from 'svelte/reactivity';
import type { DashboardCase } from '$lib/features/dashboard/types';

export class DashboardPageState {
	isRefreshing = $state(false);
	lastRefreshedTime = $state('Just now');
	selectedApplication = $state<DashboardCase | null>(null);
	isInspectModalOpen = $state(false);

	async handleManualRefresh(): Promise<void> {
		this.isRefreshing = true;
		await invalidate('db:dashboard');
		setTimeout(() => {
			this.isRefreshing = false;
			const now = new SvelteDate();
			this.lastRefreshedTime = now.toLocaleTimeString([], {
				hour: '2-digit',
				minute: '2-digit',
				second: '2-digit'
			});
		}, 600);
	}

	handleInspectApp(app: DashboardCase): void {
		this.selectedApplication = app;
		this.isInspectModalOpen = true;
	}
}
