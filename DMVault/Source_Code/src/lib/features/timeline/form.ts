import { toast } from 'svelte-sonner';
import type { SubmitFunction } from '@sveltejs/kit';

interface TimelineEnhanceOptions {
	/** Runs after a successful action (e.g. close the dialog, exit edit mode). */
	onSuccess?: () => void;
	/** Fires true when the request starts, false when the result arrives (double-submit guard). */
	onSubmittingChange?: (submitting: boolean) => void;
}

/**
 * Standard flow for the five timeline form actions: toast the server's
 * success/failure message, then apply the default update (re-runs the load so
 * cards reflect the change). Mirrors the archive-dialog pattern.
 */
export function timelineEnhance(options: TimelineEnhanceOptions = {}): SubmitFunction {
	return () => {
		options.onSubmittingChange?.(true);
		return async ({ result, update }) => {
			options.onSubmittingChange?.(false);
			if (result.type === 'failure') {
				const message = (result.data as { formError?: string } | undefined)?.formError;
				toast.error(message ?? 'Something went wrong. Please try again.');
				return;
			}
			if (result.type === 'success') {
				const message = (result.data as { message?: string } | undefined)?.message;
				toast.success(message ?? 'Done.');
				options.onSuccess?.();
			}
			await update();
		};
	};
}
