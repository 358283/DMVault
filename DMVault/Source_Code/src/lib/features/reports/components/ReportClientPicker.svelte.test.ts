import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import ReportClientPicker from './ReportClientPicker.svelte';
import type { ReportClientOption } from '../types';

const ACME: ReportClientOption = {
	client_id: 'a0000000-0000-4000-8000-000000000003',
	is_individual: false,
	first_name: 'Ricardo',
	middle_name: 'Tan',
	last_name: 'Lim',
	company_name: 'Acme Ventures Corp.',
	tin: '123-456-789',
	email: 'rlim@acmeventures.ph'
};

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

describe('ReportClientPicker', () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	test('searches the server, selects a client, and clears it', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ clients: [ACME] }));
		const onSelect = vi.fn();

		render(ReportClientPicker, {
			props: { selected: null, selectedId: null, onSelect, debounceMs: 0 }
		});

		await userEvent.click(page.getByRole('button', { name: 'Select a client…' }));
		await expect
			.element(page.getByText('Type at least 2 characters to search clients.'))
			.toBeInTheDocument();

		const search = page.getByRole('textbox', { name: 'Search clients' });
		await userEvent.fill(search, 'acme');

		await expect.element(page.getByText('Acme Ventures Corp.')).toBeInTheDocument();
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringContaining('/api/reports/clients?q=acme'),
			expect.anything()
		);

		await userEvent.click(page.getByRole('button', { name: /Acme Ventures Corp/ }));
		expect(onSelect).toHaveBeenCalledWith(ACME);
		await expect.element(page.getByText('Acme Ventures Corp.')).toBeInTheDocument();

		await userEvent.click(page.getByLabelText('Clear selection'));
		expect(onSelect).toHaveBeenLastCalledWith(null);
	});

	test('surfaces search failures and retries on demand', async () => {
		fetchMock.mockResolvedValueOnce(
			jsonResponse({ clients: [], error: 'Search is unavailable.' }, 500)
		);
		const onSelect = vi.fn();

		render(ReportClientPicker, {
			props: { selected: null, selectedId: null, onSelect, debounceMs: 0 }
		});

		await userEvent.click(page.getByRole('button', { name: 'Select a client…' }));
		await userEvent.fill(page.getByRole('textbox', { name: 'Search clients' }), 'acme');

		await expect.element(page.getByText('Search is unavailable.')).toBeInTheDocument();

		fetchMock.mockResolvedValueOnce(jsonResponse({ clients: [ACME] }));
		await userEvent.click(page.getByRole('button', { name: 'Retry' }));

		await expect.element(page.getByText('Acme Ventures Corp.')).toBeInTheDocument();
	});
});
