import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import type { ApplicationFile, CryptoResult, KeyDirectoryEntry } from '../types';
import type { AccessEntry } from '../crypto/share';

const { fetchAccessListResult, fetchKeyDirectoryResult } = vi.hoisted(() => ({
	fetchAccessListResult: vi.fn<() => Promise<CryptoResult<AccessEntry[]>>>(),
	fetchKeyDirectoryResult: vi.fn<() => Promise<CryptoResult<KeyDirectoryEntry[]>>>()
}));

vi.mock('$lib/services/supabase/client', () => ({
	createBrowserSupabaseClient: vi.fn(() => ({}))
}));

vi.mock('../crypto/share', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../crypto/share')>();
	return {
		...actual,
		fetchAccessListResult,
		fetchKeyDirectoryResult
	};
});

import ViewAccessDialog from './ViewAccessDialog.svelte';

const FILE: ApplicationFile = {
	file_id: '11111111-1111-4111-8111-111111111111',
	application_id: '22222222-2222-4222-8222-222222222222',
	uploader_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
	uploader_name: 'J. Ong',
	file_name: 'NoVault FileChain.png',
	mime_type: 'image/png',
	size: 2048,
	storage_path: '11111111-1111-4111-8111-111111111111/1',
	original_hash: 'hash',
	encrypted_hash: 'ehash',
	file_nonce: 'nonce',
	current_version: 1,
	category: 'Other',
	is_archived: false,
	archived_at: null,
	created_at: '2026-11-06T10:39:21Z',
	updated_at: '2026-11-06T10:39:21Z'
};

const JAYCEE: KeyDirectoryEntry = {
	user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
	public_key: 'pk-jaycee',
	first_name: 'Jaycee Mark',
	middle_name: null,
	last_name: 'Ong',
	role: 'System Admin'
};

const JOHN: KeyDirectoryEntry = {
	user_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
	public_key: 'pk-john',
	first_name: 'John Mark',
	middle_name: null,
	last_name: 'Ong',
	role: 'Copyright Team'
};

const ARCHIVED_USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

describe('ViewAccessDialog', () => {
	test('renders recipients sharing initials and grant dates without getting stuck loading', async () => {
		fetchAccessListResult.mockResolvedValue({
			success: true,
			data: [
				{ user_id: JAYCEE.user_id, created_at: '2026-11-06T10:39:21Z' },
				{ user_id: JOHN.user_id, created_at: '2026-11-06T10:39:21Z' },
				{ user_id: ARCHIVED_USER_ID, created_at: '2026-11-06T10:39:21Z' }
			]
		});
		fetchKeyDirectoryResult.mockResolvedValue({
			success: true,
			data: [JAYCEE, JOHN]
		});

		render(ViewAccessDialog, {
			props: {
				open: true,
				file: FILE,
				onClose: () => {}
			}
		});

		await expect.element(page.getByText('Jaycee Mark Ong')).toBeInTheDocument();
		await expect.element(page.getByText('John Mark Ong')).toBeInTheDocument();
		await expect.element(page.getByText('Loading access list…')).not.toBeInTheDocument();
		await expect.element(page.getByText('Unknown user')).not.toBeInTheDocument();
	});

	test('surfaces an error and reloads when Retry is clicked', async () => {
		fetchAccessListResult
			.mockResolvedValueOnce({
				success: false,
				error: 'Could not load access list. Try again.'
			})
			.mockResolvedValueOnce({
				success: true,
				data: [{ user_id: JAYCEE.user_id, created_at: '2026-11-06T10:39:21Z' }]
			});
		fetchKeyDirectoryResult.mockResolvedValue({
			success: true,
			data: [JAYCEE]
		});

		render(ViewAccessDialog, {
			props: {
				open: true,
				file: FILE,
				onClose: () => {}
			}
		});

		await expect
			.element(page.getByText('Could not load access list. Try again.'))
			.toBeInTheDocument();

		await userEvent.click(page.getByRole('button', { name: 'Retry' }));
		await expect.element(page.getByText('Jaycee Mark Ong')).toBeInTheDocument();
	});
});
