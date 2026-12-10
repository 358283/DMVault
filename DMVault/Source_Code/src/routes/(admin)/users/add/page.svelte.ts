import { goto } from '$app/navigation';

/**
 * Page-local state for /users/add: owns the unsaved-changes guard.
 * The form fields themselves live in the superform store; this class tracks
 * the discard-confirmation dialog and the navigation that triggered it.
 */
export class AddUserPageState {
	discardOpen = $state(false);
	/** Where to go once the user confirms discarding their inputs. */
	private pendingHref: string | null = $state(null);
	/** Set after a successful invite, disarms every leave guard. */
	completed = $state(false);

	/**
	 * Attempts to leave for `href`. When the form is dirty the confirmation
	 * dialog opens instead and the href is stashed for later.
	 */
	requestLeave(href: string, isDirty: boolean): void {
		if (!isDirty || this.completed) {
			void goto(href);
			return;
		}
		this.pendingHref = href;
		this.discardOpen = true;
	}

	/** Confirms discarding: closes the dialog and resumes the queued navigation. */
	confirmDiscard(): void {
		this.discardOpen = false;
		this.completed = true; // disarm beforeNavigate for the resume jump
		const href = this.pendingHref ?? '/users';
		this.pendingHref = null;
		void goto(href);
	}

	cancelDiscard(): void {
		this.discardOpen = false;
		this.pendingHref = null;
	}
}
