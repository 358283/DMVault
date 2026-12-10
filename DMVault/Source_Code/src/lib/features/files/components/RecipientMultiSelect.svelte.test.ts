import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import RecipientMultiSelect from './RecipientMultiSelect.svelte';
import type { KeyDirectoryEntry } from '../types';

const FILE_A = '11111111-1111-4111-8111-111111111111';
const FILE_B = '22222222-2222-4222-8222-222222222222';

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

const JANE: KeyDirectoryEntry = {
	user_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
	public_key: 'pk-jane',
	first_name: 'Jane',
	middle_name: null,
	last_name: 'Roe',
	role: 'Patent Team'
};

const USERS = [JAYCEE, JOHN, JANE];

describe('RecipientMultiSelect', () => {
	test('searches by full name and supports multi-select', async () => {
		render(RecipientMultiSelect, {
			props: {
				users: USERS,
				value: [],
				fileIds: [FILE_A],
				accessByFile: new Map()
			}
		});

		await userEvent.click(page.getByRole('combobox'));
		const search = page.getByRole('combobox', { name: 'Search recipients' });
		await expect.element(search).toBeInTheDocument();

		await userEvent.fill(search, 'John');
		await expect.element(page.getByText('John Mark Ong')).toBeInTheDocument();
		await expect.element(page.getByText('Jaycee Mark Ong')).not.toBeInTheDocument();

		await userEvent.click(page.getByText('John Mark Ong'));
		await expect.element(page.getByText('1 selected')).toBeInTheDocument();

		await userEvent.fill(search, 'Jane');
		await userEvent.click(page.getByText('Jane Roe'));
		await expect.element(page.getByText('2 selected')).toBeInTheDocument();
	});

	test('disables recipients who already have access to every file', async () => {
		render(RecipientMultiSelect, {
			props: {
				users: USERS,
				value: [],
				fileIds: [FILE_A],
				accessByFile: new Map([[FILE_A, new Set([JOHN.user_id])]])
			}
		});

		await userEvent.click(page.getByRole('combobox'));

		await expect.element(page.getByText('Has Access')).toBeInTheDocument();
		await expect
			.element(page.getByRole('option', { name: /John Mark Ong/ }))
			.toHaveAttribute('data-disabled');
		await expect.element(page.getByText('0 selected')).toBeInTheDocument();
	});

	test('shows a partial access count for a multi-file scope', async () => {
		render(RecipientMultiSelect, {
			props: {
				users: USERS,
				value: [],
				fileIds: [FILE_A, FILE_B],
				accessByFile: new Map([[FILE_A, new Set([JOHN.user_id])]])
			}
		});

		await userEvent.click(page.getByRole('combobox'));

		await expect.element(page.getByText('Access 1/2')).toBeInTheDocument();
	});
});
