import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	filesRealtimeTopic,
	VaultFileEventBroadcastSchema,
	type VaultFileEventBroadcast
} from './types';

const { mockClient, mockPage, mockGoto, mockInvalidate } = vi.hoisted(() => ({
	mockClient: {} as Record<string, unknown>,
	mockPage: {
		data: { user: { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }, permissions: [] },
		url: new URL('http://localhost/files/ffffffff-ffff-4fff-8fff-ffffffffffff')
	},
	mockGoto: vi.fn(),
	mockInvalidate: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('$lib/services/supabase/client', () => ({
	createBrowserSupabaseClient: () => mockClient
}));
vi.mock('$app/state', () => ({ page: mockPage }));
vi.mock('$app/navigation', () => ({ goto: mockGoto, invalidate: mockInvalidate }));
vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }
}));
// Crypto pipeline is irrelevant here; keep WASM out of the node test run.
vi.mock('./crypto/vault', () => ({ isVaultUnlocked: () => false }));
vi.mock('./crypto/share', () => ({ fetchKeyDirectory: vi.fn(), resolveShareActor: vi.fn() }));
vi.mock('./crypto/upload', () => ({ uploadEncryptedFile: vi.fn() }));
vi.mock('./crypto/decrypt', () => ({ decryptFile: vi.fn(), saveBlob: vi.fn() }));

import { VaultWorkspaceState } from './vault-state.svelte';

const APP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const APP_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FILE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const METADATA_ENVELOPE: VaultFileEventBroadcast = {
	event: 'files_changed',
	payload: { file_id: FILE_ID, application_id: APP_A, kind: 'metadata', op: 'INSERT' }
};

type BroadcastHandler = (raw: unknown) => void;
type StatusHandler = (status: string, err?: unknown) => void;

interface ChannelCapture {
	topic: string;
	config: unknown;
	event: string;
	broadcast: BroadcastHandler;
	status: StatusHandler;
}

/** Captures every channel the state class builds, in creation order. */
function wireClient(): ChannelCapture[] {
	const captures: ChannelCapture[] = [];
	mockClient.channel = vi.fn().mockImplementation((topic: string, opts: unknown) => {
		const capture = { topic, config: opts } as ChannelCapture;
		const channelObj: Record<string, unknown> = {};
		// supabase-js: .on() and .subscribe() both return the channel itself.
		channelObj.on = vi
			.fn()
			.mockImplementation((_type: string, filter: { event: string }, cb: BroadcastHandler) => {
				capture.event = filter.event;
				capture.broadcast = cb;
				return channelObj;
			});
		channelObj.subscribe = vi.fn().mockImplementation((statusCb: StatusHandler) => {
			capture.status = statusCb;
			return channelObj;
		});
		captures.push(capture);
		return channelObj;
	});
	mockClient.removeChannel = vi.fn().mockResolvedValue('ok');
	return captures;
}

function makeState(): VaultWorkspaceState {
	return new VaultWorkspaceState([], [], { invalidateKey: 'db:client-vault' });
}

describe('filesRealtimeTopic', () => {
	it('builds the per-application topic', () => {
		expect(filesRealtimeTopic(APP_A)).toBe(`application:${APP_A}:files`);
	});
});

describe('VaultFileEventBroadcastSchema', () => {
	it('accepts a metadata ping', () => {
		expect(VaultFileEventBroadcastSchema.safeParse(METADATA_ENVELOPE).success).toBe(true);
	});

	it('accepts an access ping', () => {
		const envelope = {
			event: 'files_changed',
			payload: { file_id: FILE_ID, application_id: APP_A, kind: 'access', op: 'DELETE' }
		};
		expect(VaultFileEventBroadcastSchema.safeParse(envelope).success).toBe(true);
	});

	it('rejects an unknown event name', () => {
		const parsed = VaultFileEventBroadcastSchema.safeParse({
			...METADATA_ENVELOPE,
			event: 'something_else'
		});
		expect(parsed.success).toBe(false);
	});

	it('rejects a malformed payload', () => {
		const parsed = VaultFileEventBroadcastSchema.safeParse({
			event: 'files_changed',
			payload: { file_id: 'not-a-uuid', application_id: APP_A, kind: 'metadata', op: 'INSERT' }
		});
		expect(parsed.success).toBe(false);
	});

	it('rejects an unknown op', () => {
		const parsed = VaultFileEventBroadcastSchema.safeParse({
			event: 'files_changed',
			payload: { ...METADATA_ENVELOPE.payload, op: 'TRUNCATE' }
		});
		expect(parsed.success).toBe(false);
	});
});

describe('VaultWorkspaceState realtime', () => {
	beforeEach(() => {
		for (const key of Object.keys(mockClient)) delete mockClient[key];
		mockInvalidate.mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('subscribes to one private channel per application section', () => {
		const captures = wireClient();
		const state = makeState();
		state.syncRealtime([APP_A, APP_B]);

		expect(captures).toHaveLength(2);
		expect(captures[0].topic).toBe(`application:${APP_A}:files`);
		expect(captures[0].config).toEqual({ config: { private: true } });
		expect(captures[0].event).toBe('files_changed');
		expect(captures[1].topic).toBe(`application:${APP_B}:files`);
		state.destroyRealtime();
	});

	it('keeps existing channels when re-synced with the same sections', () => {
		const captures = wireClient();
		const state = makeState();
		state.syncRealtime([APP_A, APP_B]);
		state.syncRealtime([APP_B, APP_A]);

		expect(captures).toHaveLength(2);
		expect(mockClient.removeChannel).not.toHaveBeenCalled();
		state.destroyRealtime();
	});

	it('drops only the channels of sections that disappeared', () => {
		const captures = wireClient();
		const state = makeState();
		state.syncRealtime([APP_A, APP_B]);
		state.syncRealtime([APP_A]);

		expect(captures).toHaveLength(2);
		expect(mockClient.removeChannel).toHaveBeenCalledTimes(1);
		state.destroyRealtime();
	});

	it('debounces a burst of pings into a single invalidation', async () => {
		vi.useFakeTimers();
		const captures = wireClient();
		const state = makeState();
		state.syncRealtime([APP_A]);

		captures[0].broadcast(METADATA_ENVELOPE);
		captures[0].broadcast({
			event: 'files_changed',
			payload: { ...METADATA_ENVELOPE.payload, kind: 'access' }
		});
		captures[0].broadcast(METADATA_ENVELOPE);

		expect(mockInvalidate).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(900);
		expect(mockInvalidate).toHaveBeenCalledTimes(1);
		expect(mockInvalidate).toHaveBeenCalledWith('db:client-vault');
		state.destroyRealtime();
	});

	it('ignores malformed broadcasts', async () => {
		vi.useFakeTimers();
		const captures = wireClient();
		const state = makeState();
		state.syncRealtime([APP_A]);

		captures[0].broadcast({ event: 'nope' });
		await vi.advanceTimersByTimeAsync(2000);
		expect(mockInvalidate).not.toHaveBeenCalled();
		state.destroyRealtime();
	});

	it('tears down all channels and drops a pending refresh on destroy', async () => {
		vi.useFakeTimers();
		const captures = wireClient();
		const state = makeState();
		state.syncRealtime([APP_A, APP_B]);
		captures[0].broadcast(METADATA_ENVELOPE);

		state.destroyRealtime();
		expect(mockClient.removeChannel).toHaveBeenCalledTimes(2);

		await vi.advanceTimersByTimeAsync(2000);
		expect(mockInvalidate).not.toHaveBeenCalled();
	});
});
