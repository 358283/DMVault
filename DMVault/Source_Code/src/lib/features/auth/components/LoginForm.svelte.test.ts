import { expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import LoginForm from './LoginForm.svelte';
import { loginSchema } from '../types';

test('renders the login form fields and submit action', async () => {
	const form = await superValidate(zod(loginSchema));
	const { getByLabelText, getByRole } = render(LoginForm, { props: { form } });

	await expect.element(getByLabelText('Email')).toBeInTheDocument();
	await expect.element(getByLabelText('Password')).toBeInTheDocument();
	await expect.element(getByRole('button', { name: 'Log In' })).toBeInTheDocument();
});

test('renders validation messages from the validated form', async () => {
	const form = await superValidate({ email: 'invalid-email', password: 'short' }, zod(loginSchema));
	const { getByText } = render(LoginForm, { props: { form } });

	await expect.element(getByText('Please enter a valid email address')).toBeInTheDocument();
	await expect
		.element(getByText('Password must be at least 7 characters long'))
		.toBeInTheDocument();
});

test('caps input lengths and wires password-manager autocomplete', async () => {
	const form = await superValidate(zod(loginSchema));
	const { getByLabelText } = render(LoginForm, { props: { form } });

	const email = getByLabelText('Email');
	await expect.element(email).toHaveAttribute('maxlength', '254');
	await expect.element(email).toHaveAttribute('autocomplete', 'email');

	const password = getByLabelText('Password');
	await expect.element(password).toHaveAttribute('maxlength', '128');
	await expect.element(password).toHaveAttribute('autocomplete', 'current-password');
});
