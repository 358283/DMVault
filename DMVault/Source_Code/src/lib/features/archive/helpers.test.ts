import { describe, expect, it } from 'vitest';
import {
	buildBatchRestorePayload,
	buildRestorePayload,
	computePurgeScope,
	countArchiveCategories,
	cycleArchiveSort,
	daysRemaining,
	describePurgeScope,
	filterArchivedItems,
	flattenArchivedItems,
	parseArchiveSorts,
	serializeArchiveSorts,
	sortArchivedItems
} from './helpers';
import type { ArchivedItem, ArchivedItemsPayload, ArchiveSortRule } from './types';
import { getDaysRemainingUrgency } from './types';

// ─── Fixtures ────────────────────────────────────────────────────────────────

const NOW = new Date('2026-08-05T00:00:00.000Z');

const CLIENT_ID = '11111111-1111-1111-1111-111111111111';
const APP_ID = '22222222-2222-2222-2222-222222222222';
const APP_ID_2 = '22222222-2222-2222-2222-222222222223';
const FILE_ID = '33333333-3333-3333-3333-333333333333';
const FILE_ID_2 = '33333333-3333-3333-3333-333333333334';

function makePayload(overrides: Partial<ArchivedItemsPayload> = {}): ArchivedItemsPayload {
	return {
		clients: [
			{
				client_id: CLIENT_ID,
				display_name: 'Acme Corp',
				is_individual: false,
				email: 'legal@acme.test',
				archived_at: '2026-07-20T00:00:00.000Z',
				archived_application_ids: [APP_ID],
				archived_application_count: 1,
				active_application_count: 0,
				archived_file_count: 1
			}
		],
		applications: [
			{
				application_id: APP_ID,
				application_number: 'APP-2026-001',
				title_of_invention: 'Solar Panel Mount',
				status: 'Pending',
				archived_at: '2026-07-20T00:00:00.000Z',
				client_id: CLIENT_ID,
				client_name: 'Acme Corp',
				client_is_archived: true,
				archived_file_ids: [FILE_ID],
				archived_file_count: 1,
				active_file_count: 0
			}
		],
		files: [
			{
				file_id: FILE_ID,
				file_name: 'spec.pdf',
				category: 'Specification',
				size: 1024,
				archived_at: '2026-07-20T00:00:00.000Z',
				application_id: APP_ID,
				application_title: 'Solar Panel Mount',
				application_is_archived: true,
				client_id: CLIENT_ID,
				client_name: 'Acme Corp'
			}
		],
		...overrides
	};
}

function makeItem(overrides: Partial<ArchivedItem>): ArchivedItem {
	return {
		kind: 'file',
		key: 'file:x',
		id: 'x',
		name: 'Item',
		context: '',
		archivedAt: '2026-07-20T00:00:00.000Z',
		daysRemaining: 15,
		parent: null,
		linkedChildren: [],
		...overrides
	};
}

// ─── daysRemaining ───────────────────────────────────────────────────────────

describe('daysRemaining', () => {
	it('returns 30 for an item archived right now', () => {
		expect(daysRemaining(NOW.toISOString(), NOW)).toBe(30);
	});

	it('returns 7 when 23 days have elapsed', () => {
		const archived = new Date(NOW.getTime() - 23 * 86400000).toISOString();
		expect(daysRemaining(archived, NOW)).toBe(7);
	});

	it('clamps at 0 past the window', () => {
		const archived = new Date(NOW.getTime() - 45 * 86400000).toISOString();
		expect(daysRemaining(archived, NOW)).toBe(0);
	});

	it('rounds up partial days', () => {
		const archived = new Date(NOW.getTime() - 10 * 86400000 - 3600000).toISOString();
		expect(daysRemaining(archived, NOW)).toBe(20);
	});

	it('falls back to the full window for invalid dates', () => {
		expect(daysRemaining('not-a-date', NOW)).toBe(30);
	});
});

describe('getDaysRemainingUrgency', () => {
	it('is critical at or under 7 days', () => {
		expect(getDaysRemainingUrgency(0)).toBe('critical');
		expect(getDaysRemainingUrgency(7)).toBe('critical');
	});

	it('is warning between 8 and 14 days', () => {
		expect(getDaysRemainingUrgency(8)).toBe('warning');
		expect(getDaysRemainingUrgency(14)).toBe('warning');
	});

	it('is normal beyond 14 days', () => {
		expect(getDaysRemainingUrgency(15)).toBe('normal');
		expect(getDaysRemainingUrgency(30)).toBe('normal');
	});
});

// ─── flattenArchivedItems ────────────────────────────────────────────────────

describe('flattenArchivedItems', () => {
	it('flattens all three categories with relational context', () => {
		const items = flattenArchivedItems(makePayload(), NOW);
		expect(items).toHaveLength(3);

		const client = items.find((i) => i.kind === 'client');
		expect(client?.name).toBe('Acme Corp');
		expect(client?.context).toBe('legal@acme.test');
		expect(client?.linkedChildren).toEqual([
			{ kind: 'application', id: APP_ID, name: 'Solar Panel Mount' }
		]);

		const app = items.find((i) => i.kind === 'application');
		expect(app?.parent).toEqual({
			kind: 'client',
			id: CLIENT_ID,
			name: 'Acme Corp',
			isArchived: true
		});
		expect(app?.linkedChildren).toEqual([{ kind: 'file', id: FILE_ID, name: 'spec.pdf' }]);

		const file = items.find((i) => i.kind === 'file');
		expect(file?.parent).toEqual({
			kind: 'application',
			id: APP_ID,
			name: 'Solar Panel Mount',
			isArchived: true
		});
		expect(file?.linkedChildren).toEqual([]);
	});

	it('computes days remaining against the provided clock', () => {
		const items = flattenArchivedItems(makePayload(), NOW);
		// Archived 2026-07-20, now 2026-08-05 → 16 days elapsed → 14 remaining.
		expect(items[0].daysRemaining).toBe(14);
	});

	it('handles an empty payload', () => {
		expect(flattenArchivedItems({ clients: [], applications: [], files: [] })).toEqual([]);
	});

	it('produces null parent for files without an application', () => {
		const payload = makePayload({
			files: [
				{
					...makePayload().files[0],
					application_id: null,
					application_title: null,
					application_is_archived: false,
					client_id: null,
					client_name: null
				}
			]
		});
		const file = flattenArchivedItems(payload, NOW).find((i) => i.kind === 'file');
		expect(file?.parent).toBeNull();
	});
});

// ─── sortArchivedItems ───────────────────────────────────────────────────────

describe('sortArchivedItems', () => {
	const a = makeItem({ key: 'file:a', id: 'a', name: 'Beta', daysRemaining: 5 });
	const b = makeItem({
		key: 'application:b',
		id: 'b',
		kind: 'application',
		name: 'Alpha',
		daysRemaining: 5
	});
	const c = makeItem({ key: 'file:c', id: 'c', name: 'Gamma', daysRemaining: 20 });

	it('sorts by days remaining ascending', () => {
		expect(sortArchivedItems([c, a], [{ column: 'days_remaining', direction: 'asc' }])).toEqual([
			a,
			c
		]);
	});

	it('applies the second rule to break ties', () => {
		const sorted = sortArchivedItems(
			[a, b],
			[
				{ column: 'days_remaining', direction: 'asc' },
				{ column: 'name', direction: 'asc' }
			]
		);
		expect(sorted).toEqual([b, a]);
	});

	it('sorts by type in client → application → file order', () => {
		const client = makeItem({ key: 'client:z', id: 'z', kind: 'client' });
		const sorted = sortArchivedItems([a, client, b], [{ column: 'type', direction: 'asc' }]);
		expect(sorted.map((i) => i.kind)).toEqual(['client', 'application', 'file']);
	});

	it('respects descending direction', () => {
		const sorted = sortArchivedItems([a, c], [{ column: 'days_remaining', direction: 'desc' }]);
		expect(sorted).toEqual([c, a]);
	});
});

// ─── cycleArchiveSort ────────────────────────────────────────────────────────

describe('cycleArchiveSort', () => {
	const base: ArchiveSortRule[] = [{ column: 'days_remaining', direction: 'asc' }];

	it('plain click replaces the stack: none → asc → desc → removed', () => {
		const asc = cycleArchiveSort(base, 'name', false);
		expect(asc).toEqual([{ column: 'name', direction: 'asc' }]);
		const desc = cycleArchiveSort(asc, 'name', false);
		expect(desc).toEqual([{ column: 'name', direction: 'desc' }]);
		expect(cycleArchiveSort(desc, 'name', false)).toEqual([]);
	});

	it('shift-click appends, then flips in place, then removes', () => {
		const stacked = cycleArchiveSort(base, 'name', true);
		expect(stacked).toEqual([
			{ column: 'days_remaining', direction: 'asc' },
			{ column: 'name', direction: 'asc' }
		]);
		const flipped = cycleArchiveSort(stacked, 'name', true);
		expect(flipped).toEqual([
			{ column: 'days_remaining', direction: 'asc' },
			{ column: 'name', direction: 'desc' }
		]);
		expect(cycleArchiveSort(flipped, 'name', true)).toEqual(base);
	});
});

// ─── buildRestorePayload ─────────────────────────────────────────────────────

describe('buildRestorePayload', () => {
	it('emits just the item when there is no archived parent', () => {
		const item = makeItem({ kind: 'application', id: APP_ID });
		expect(buildRestorePayload(item, { includeParent: true, includeChildren: false })).toEqual([
			{ kind: 'application', id: APP_ID }
		]);
	});

	it('emits parent first when the parent is archived', () => {
		const item = makeItem({
			kind: 'application',
			id: APP_ID,
			parent: { kind: 'client', id: CLIENT_ID, name: 'Acme Corp', isArchived: true }
		});
		expect(buildRestorePayload(item, { includeParent: true, includeChildren: false })).toEqual([
			{ kind: 'client', id: CLIENT_ID },
			{ kind: 'application', id: APP_ID }
		]);
	});

	it('appends linked children when opted in', () => {
		const item = makeItem({
			kind: 'application',
			id: APP_ID,
			linkedChildren: [
				{ kind: 'file', id: FILE_ID, name: 'a.pdf' },
				{ kind: 'file', id: FILE_ID_2, name: 'b.pdf' }
			]
		});
		expect(buildRestorePayload(item, { includeParent: false, includeChildren: true })).toEqual([
			{ kind: 'application', id: APP_ID },
			{ kind: 'file', id: FILE_ID },
			{ kind: 'file', id: FILE_ID_2 }
		]);
	});
});

// ─── buildBatchRestorePayload ────────────────────────────────────────────────

describe('buildBatchRestorePayload', () => {
	it('auto-includes archived parents recursively', () => {
		const items = flattenArchivedItems(makePayload(), NOW);
		const file = items.find((i) => i.kind === 'file')!;

		const { payload, autoIncludedParents } = buildBatchRestorePayload([file], items);

		// file → archived application → archived client (both pulled in, parents first)
		expect(payload).toEqual([
			{ kind: 'client', id: CLIENT_ID },
			{ kind: 'application', id: APP_ID },
			{ kind: 'file', id: FILE_ID }
		]);
		expect(autoIncludedParents.map((p) => p.kind)).toEqual(['client', 'application']);
	});

	it('dedupes when parent and child are both selected', () => {
		const items = flattenArchivedItems(makePayload(), NOW);
		const app = items.find((i) => i.kind === 'application')!;
		const file = items.find((i) => i.kind === 'file')!;

		const { payload } = buildBatchRestorePayload([app, file], items);
		const keys = payload.map((p) => `${p.kind}:${p.id}`);
		expect(new Set(keys).size).toBe(keys.length);
		expect(payload).toContainEqual({ kind: 'client', id: CLIENT_ID });
	});

	it('skips parents missing from the item list (permission-filtered)', () => {
		const items = flattenArchivedItems(makePayload(), NOW);
		const app = items.find((i) => i.kind === 'application')!;
		// Client row absent - e.g. caller lacks clients.archive.
		const withoutClient = items.filter((i) => i.kind !== 'client');

		const { payload } = buildBatchRestorePayload([app], withoutClient);
		expect(payload).toEqual([{ kind: 'application', id: APP_ID }]);
	});
});

// ─── computePurgeScope / describePurgeScope ──────────────────────────────────

describe('computePurgeScope', () => {
	it('returns an empty scope for files', () => {
		const items = flattenArchivedItems(makePayload(), NOW);
		const file = items.find((i) => i.kind === 'file')!;
		expect(computePurgeScope(file, items)).toEqual({ applications: [], files: [] });
	});

	it('scopes an application to its archived files', () => {
		const items = flattenArchivedItems(makePayload(), NOW);
		const app = items.find((i) => i.kind === 'application')!;
		const scope = computePurgeScope(app, items);
		expect(scope.applications).toEqual([]);
		expect(scope.files).toEqual([{ id: FILE_ID, name: 'spec.pdf' }]);
	});

	it('scopes a client to its applications and their files', () => {
		const payload = makePayload();
		payload.applications.push({
			...payload.applications[0],
			application_id: APP_ID_2,
			title_of_invention: 'Wind Turbine Blade',
			archived_file_ids: [FILE_ID_2]
		});
		payload.files.push({
			...payload.files[0],
			file_id: FILE_ID_2,
			file_name: 'blade.dwg',
			application_id: APP_ID_2,
			application_title: 'Wind Turbine Blade'
		});
		const items = flattenArchivedItems(payload, NOW);
		const client = items.find((i) => i.kind === 'client')!;

		const scope = computePurgeScope(client, items);
		expect(scope.applications).toHaveLength(2);
		expect(scope.files.map((f) => f.id).sort()).toEqual([FILE_ID, FILE_ID_2].sort());
	});
});

describe('describePurgeScope', () => {
	it('describes the full cascade', () => {
		const item = makeItem({ kind: 'client' });
		const text = describePurgeScope(item, {
			applications: [{ id: APP_ID, name: 'App' }],
			files: [
				{ id: FILE_ID, name: 'a.pdf' },
				{ id: FILE_ID_2, name: 'b.pdf' }
			]
		});
		expect(text).toBe('this client + 1 linked application + 2 linked files');
	});

	it('describes a lone item without cascade', () => {
		const item = makeItem({ kind: 'file' });
		expect(describePurgeScope(item, { applications: [], files: [] })).toBe('this file');
	});
});

describe('filterArchivedItems', () => {
	const items = [
		makeItem({ key: 'client:1', kind: 'client', name: 'Acme Corp', daysRemaining: 20 }),
		makeItem({
			key: 'application:2',
			kind: 'application',
			name: 'Solar Panel Mount',
			context: 'APP-2026-001',
			daysRemaining: 5
		}),
		makeItem({
			key: 'file:3',
			kind: 'file',
			name: 'spec.pdf',
			context: 'Specification',
			daysRemaining: 3
		})
	];

	it('filters by category', () => {
		expect(
			filterArchivedItems(items, { search: '', category: 'client' }).map((i) => i.key)
		).toEqual(['client:1']);
		expect(
			filterArchivedItems(items, { search: '', category: 'expiring' }).map((i) => i.key)
		).toEqual(['application:2', 'file:3']);
	});

	it('fuzzy-searches across name and context fields', () => {
		expect(
			filterArchivedItems(items, { search: 'spec', category: 'all' }).map((i) => i.key)
		).toEqual(['file:3']);
		expect(
			filterArchivedItems(items, { search: 'APP-2026', category: 'all' }).map((i) => i.key)
		).toEqual(['application:2']);
	});
});

describe('countArchiveCategories', () => {
	it('counts every category plus the expiring subset', () => {
		const counts = countArchiveCategories([
			makeItem({ kind: 'client', daysRemaining: 20 }),
			makeItem({ kind: 'application', daysRemaining: 5 }),
			makeItem({ kind: 'file', daysRemaining: 3 })
		]);

		expect(counts).toEqual({ all: 3, expiring: 2, client: 1, application: 1, file: 1 });
	});
});

describe('parseArchiveSorts / serializeArchiveSorts', () => {
	it('defaults to most-urgent-first when the param is missing', () => {
		expect(parseArchiveSorts(null)).toEqual([{ column: 'days_remaining', direction: 'asc' }]);
	});

	it('parses valid rules and drops invalid or duplicate ones', () => {
		expect(parseArchiveSorts('name:desc,type:asc,name:asc,bogus:asc,archived_at:up')).toEqual([
			{ column: 'name', direction: 'desc' },
			{ column: 'type', direction: 'asc' }
		]);
	});

	it('falls back to the default when no rule survives parsing', () => {
		expect(parseArchiveSorts('nope:asc')).toEqual([{ column: 'days_remaining', direction: 'asc' }]);
	});

	it('serializes rules and treats an empty list as the default', () => {
		const rules: ArchiveSortRule[] = [
			{ column: 'name', direction: 'desc' },
			{ column: 'type', direction: 'asc' }
		];
		expect(serializeArchiveSorts(rules)).toBe('name:desc,type:asc');
		expect(serializeArchiveSorts([])).toBeNull();
	});
});
