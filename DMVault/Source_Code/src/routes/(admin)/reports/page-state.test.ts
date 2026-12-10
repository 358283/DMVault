import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGoto, mockPage } = vi.hoisted(() => ({
	mockGoto: vi.fn(),
	mockPage: {
		url: new URL(
			'http://localhost/reports?report=client&preset=ytd&client=a0000000-0000-4000-8000-000000000001'
		)
	}
}));

vi.mock('$app/navigation', () => ({ goto: mockGoto }));
vi.mock('$app/state', () => ({ page: mockPage }));

import { ReportsPageState } from './page.svelte';

const NEXT_CLIENT = 'a0000000-0000-4000-8000-000000000003';

describe('ReportsPageState.selectClient', () => {
	beforeEach(() => {
		mockGoto.mockClear();
	});

	it('sets the client while preserving the report type and period', () => {
		new ReportsPageState().selectClient(NEXT_CLIENT);

		expect(mockGoto).toHaveBeenCalledOnce();
		const [href, options] = mockGoto.mock.calls[0];
		const url = new URL(href, 'http://localhost');
		expect(url.searchParams.get('report')).toBe('client');
		expect(url.searchParams.get('client')).toBe(NEXT_CLIENT);
		expect(url.searchParams.get('preset')).toBe('ytd');
		expect(options).toEqual({ keepFocus: true, noScroll: true });
	});

	it('clears the client when passed null', () => {
		new ReportsPageState().selectClient(null);

		const url = new URL(mockGoto.mock.calls[0][0], 'http://localhost');
		expect(url.searchParams.has('client')).toBe(false);
		expect(url.searchParams.get('report')).toBe('client');
	});
});
