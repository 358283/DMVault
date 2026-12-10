import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_BAN_DURATION, setAuthAccountBanned } from './auth-ban';

const { updateUserById } = vi.hoisted(() => ({ updateUserById: vi.fn() }));

vi.mock('$lib/server/supabase/admin', () => ({
	createServiceClient: () => ({ auth: { admin: { updateUserById } } })
}));

const USER_ID = 'b47ac10b-58cc-4372-a567-0e02b2c3d401';

beforeEach(() => {
	vi.clearAllMocks();
	updateUserById.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
});

describe('setAuthAccountBanned', () => {
	it('bans the auth user for archiving', async () => {
		await setAuthAccountBanned(USER_ID, true);

		expect(updateUserById).toHaveBeenCalledWith(USER_ID, {
			ban_duration: AUTH_BAN_DURATION
		});
	});

	it('lifts the ban on restore', async () => {
		await setAuthAccountBanned(USER_ID, false);

		expect(updateUserById).toHaveBeenCalledWith(USER_ID, { ban_duration: 'none' });
	});

	it('logs but does not throw when the Auth server rejects the update', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		updateUserById.mockResolvedValue({
			data: { user: null },
			error: { message: 'User not found' }
		});

		await expect(setAuthAccountBanned(USER_ID, true)).resolves.toBeUndefined();
		expect(errorSpy).toHaveBeenCalledWith(`Failed to ban auth user ${USER_ID}: User not found`);
	});

	it('logs but does not throw on a transport failure', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const transportError = new TypeError('fetch failed');
		updateUserById.mockRejectedValue(transportError);

		await expect(setAuthAccountBanned(USER_ID, false)).resolves.toBeUndefined();
		expect(errorSpy).toHaveBeenCalledWith(`Failed to unban auth user ${USER_ID}:`, transportError);
	});
});
