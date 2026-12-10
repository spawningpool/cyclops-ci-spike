'use client';

import { useActionState, useEffect, useRef } from 'react';

import { inviteTeammate } from '@/actions/team';
import { initialFormState } from '@/lib/form-state';

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteTeammate, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state.ok]);

  return (
    <form action={action} ref={formRef} aria-label="Invite a teammate">
      <div className="row">
        <div>
          <label htmlFor="invite-email">Email</label>
          <input id="invite-email" name="email" type="email" required />
        </div>
        <button type="submit" className="primary" disabled={pending}>
          Send invite
        </button>
      </div>
      {state.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
    </form>
  );
}
