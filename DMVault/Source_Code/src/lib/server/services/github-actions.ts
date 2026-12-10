import { env } from '$env/dynamic/private';

const GITHUB_API = 'https://api.github.com';

/**
 * Dispatches a `workflow_dispatch` event for one of the repo's workflows.
 * Uses a fine-grained PAT scoped to Actions: Read & Write on the configured repository only.
 * Throws with the GitHub error body on failure — callers decide how to log/recover.
 */
export async function dispatchWorkflow(
	workflowId: string,
	inputs: Record<string, string>
): Promise<void> {
	const repoOwner = env.GITHUB_REPO_OWNER;
	const repoName = env.GITHUB_REPO_NAME;
	const pat = env.GITHUB_PAT;

	if (!repoOwner || !repoName || !pat) {
		throw new Error(
			'Missing GITHUB_REPO_OWNER, GITHUB_REPO_NAME, or GITHUB_PAT env configuration.'
		);
	}

	const response = await fetch(
		`${GITHUB_API}/repos/${repoOwner}/${repoName}/actions/workflows/${workflowId}/dispatches`,
		{
			method: 'POST',
			headers: {
				Accept: 'application/vnd.github+json',
				Authorization: `Bearer ${pat}`,
				'X-GitHub-Api-Version': '2022-11-28',
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ ref: 'main', inputs })
		}
	);

	if (!response.ok) {
		const errText = await response.text();
		throw new Error(`GitHub API returned ${response.status}: ${errText}`);
	}
}
