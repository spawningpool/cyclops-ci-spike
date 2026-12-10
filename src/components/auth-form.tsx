'use client';

import { useActionState } from 'react';

import { initialFormState, type FormState } from '@/lib/form-state';

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

interface Props {
  action: Action;
  submitLabel: string;
  withName?: boolean;
  passwordHint?: string;
}

export function AuthForm({ action, submitLabel, withName = false, passwordHint }: Props) {
  const [state, formAction, pending] = useActionState(action, initialFormState);
  return (
    <form action={formAction}>
      {withName && (
        <>
          <label htmlFor="name">Name</label>
          <input id="name" name="name" autoComplete="name" required />
        </>
      )}
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="email" required />
      <label htmlFor="password">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete={withName ? 'new-password' : 'current-password'}
        required
      />
      {passwordHint && <small>{passwordHint}</small>}
      {state.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
      <p>
        <button type="submit" className="primary" disabled={pending}>
          {submitLabel}
        </button>
      </p>
    </form>
  );
}
