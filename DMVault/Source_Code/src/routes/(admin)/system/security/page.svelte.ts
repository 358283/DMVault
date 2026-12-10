import type { BlockedIpEntry, FileIntegrityFinding } from '$lib/features/security/types';

/**
 * Page-local state for /system/security. Server data stays the source of
 * truth; this only tracks the selected block/finding and dialog visibility.
 */
export class SecurityPageState {
	unblockTarget = $state<BlockedIpEntry | null>(null);
	submitting = $state(false);
	investigationTarget = $state<FileIntegrityFinding | null>(null);

	requestUnblock(entry: BlockedIpEntry): void {
		this.unblockTarget = entry;
	}

	closeUnblock(): void {
		this.unblockTarget = null;
	}

	requestInvestigation(finding: FileIntegrityFinding): void {
		this.investigationTarget = finding;
	}

	closeInvestigation(): void {
		this.investigationTarget = null;
	}
}
