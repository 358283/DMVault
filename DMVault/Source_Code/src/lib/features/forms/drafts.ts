/**
 * Intake draft persistence - two tiers:
 *
 *   localStorage  → the JSON field snapshot (small, synchronous reads)
 *   IndexedDB     → staged File blobs (large binary data localStorage cannot
 *                   hold; a tab crash or accidental close no longer loses
 *                   hundreds of MB of staged documents)
 *
 * File entries in the JSON snapshot correlate to blobs via `id`.
 * Draft keys are namespaced per user so staff sharing a browser never see
 * each other's in-progress intakes.
 */
import {
	DRAFT_VERSION,
	type ApplicationFormState,
	type ClientFormState,
	type IntakeDraft,
	type StagedFile
} from './types';

const DB_NAME = 'dmvault-drafts';
const DB_VERSION = 1;
const STORE = 'intake-files';

/** localStorage key for a user's draft snapshot. */
export function draftKey(userId: string): string {
	return `dmvault:intake-draft:${userId}`;
}

// ─── JSON snapshot (localStorage) ─────────────────────────────────────────────

export function loadDraft(userId: string): IntakeDraft | null {
	try {
		const raw = localStorage.getItem(draftKey(userId));
		if (!raw) return null;
		const parsed = JSON.parse(raw) as IntakeDraft;
		if (parsed?.version !== DRAFT_VERSION || !parsed.client || !parsed.application) return null;
		return parsed;
	} catch {
		return null;
	}
}

export function saveDraftSnapshot(userId: string, draft: IntakeDraft): void {
	try {
		localStorage.setItem(draftKey(userId), JSON.stringify(draft));
	} catch (e) {
		// Quota errors are non-fatal - the wizard still works, the draft just
		// stops persisting until storage frees up.
		console.warn('Failed to persist intake draft:', e);
	}
}

export function clearDraftSnapshot(userId: string): void {
	try {
		localStorage.removeItem(draftKey(userId));
	} catch {
		/* storage unavailable - nothing to clear */
	}
}

/** A draft with no meaningful content is not worth prompting to resume. */
export function isDraftMeaningful(draft: IntakeDraft | null): draft is IntakeDraft {
	if (!draft) return false;
	if (draft.client.clientId) return true;
	if (draft.files.length > 0) return true;
	const c = draft.client;
	const a = draft.application;
	return [
		c.firstName,
		c.lastName,
		c.email,
		c.mobileNumber,
		c.nationality,
		c.companyName,
		c.companyAddress,
		a.titleOfInvention,
		a.remarks,
		a.teamAssigned
	].some((v) => v.trim() !== '');
}

export function buildDraft(params: {
	currentStep: number;
	maxVisitedStep: number;
	client: ClientFormState;
	application: ApplicationFormState;
	skipFiles: boolean;
	files: StagedFile[];
}): IntakeDraft {
	return {
		version: DRAFT_VERSION,
		savedAt: new Date().toISOString(),
		currentStep: params.currentStep,
		maxVisitedStep: params.maxVisitedStep,
		client: { ...params.client },
		application: {
			...params.application,
			inventorNames: [...params.application.inventorNames],
			contactDetails: [...params.application.contactDetails]
		},
		skipFiles: params.skipFiles,
		files: params.files.map((f) => ({
			id: f.id,
			name: f.file.name,
			size: f.file.size,
			type: f.file.type,
			category: f.category
		}))
	};
}

// ─── File blobs (IndexedDB) ───────────────────────────────────────────────────

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		request.onupgradeneeded = () => {
			if (!request.result.objectStoreNames.contains(STORE)) {
				request.result.createObjectStore(STORE);
			}
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

function blobKey(userId: string, fileId: string): string {
	return `${userId}:${fileId}`;
}

/** Persists one staged blob; resolves false when IndexedDB is unavailable. */
export async function saveDraftBlob(userId: string, fileId: string, blob: Blob): Promise<boolean> {
	try {
		const db = await openDb();
		return await new Promise<boolean>((resolve) => {
			const tx = db.transaction(STORE, 'readwrite');
			tx.objectStore(STORE).put(blob, blobKey(userId, fileId));
			tx.oncomplete = () => resolve(true);
			tx.onerror = () => resolve(false);
			tx.onabort = () => resolve(false);
		});
	} catch {
		return false;
	}
}

export async function loadDraftBlob(userId: string, fileId: string): Promise<Blob | null> {
	try {
		const db = await openDb();
		return await new Promise<Blob | null>((resolve) => {
			const request = db
				.transaction(STORE, 'readonly')
				.objectStore(STORE)
				.get(blobKey(userId, fileId));
			request.onsuccess = () => resolve((request.result as Blob | undefined) ?? null);
			request.onerror = () => resolve(null);
		});
	} catch {
		return null;
	}
}

export async function deleteDraftBlob(userId: string, fileId: string): Promise<void> {
	try {
		const db = await openDb();
		await new Promise<void>((resolve) => {
			const tx = db.transaction(STORE, 'readwrite');
			tx.objectStore(STORE).delete(blobKey(userId, fileId));
			tx.oncomplete = () => resolve();
			tx.onerror = () => resolve();
		});
	} catch {
		/* best effort */
	}
}

/** Removes every blob for a user's draft (submit success / discard). */
export async function clearDraftBlobs(userId: string): Promise<void> {
	try {
		const db = await openDb();
		await new Promise<void>((resolve) => {
			const tx = db.transaction(STORE, 'readwrite');
			const cursorRequest = tx.objectStore(STORE).openCursor();
			cursorRequest.onsuccess = () => {
				const cursor = cursorRequest.result;
				if (!cursor) return;
				if (typeof cursor.key === 'string' && cursor.key.startsWith(`${userId}:`)) {
					cursor.delete();
				}
				cursor.continue();
			};
			tx.oncomplete = () => resolve();
			tx.onerror = () => resolve();
		});
	} catch {
		/* best effort */
	}
}
