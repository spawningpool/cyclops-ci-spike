'use client';

import { useActionState, useEffect, useState } from 'react';

import { createProject, deleteProject, renameProject } from '@/actions/projects';
import { initialFormState } from '@/lib/form-state';

export function NewProject() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createProject, initialFormState);
  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  if (!open) {
    return (
      <button type="button" className="primary" onClick={() => setOpen(true)}>
        New project
      </button>
    );
  }
  return (
    <form action={action} aria-label="New project">
      <div className="row">
        <div>
          <label htmlFor="new-project-name">Name</label>
          <input id="new-project-name" name="name" required autoFocus />
        </div>
        <button type="submit" className="primary" disabled={pending}>
          Create
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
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

export function ProjectRow({ id, name }: { id: string; name: string }) {
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(renameProject.bind(null, id), initialFormState);
  useEffect(() => {
    if (state.ok) setEditing(false);
  }, [state.ok]);

  return (
    <li>
      {editing ? (
        <form action={action} aria-label={`Rename ${name}`} className="grow">
          <div className="row">
            <div>
              <label htmlFor={`rename-${id}`}>Name</label>
              <input id={`rename-${id}`} name="name" defaultValue={name} required autoFocus />
            </div>
            <button type="submit" className="primary" disabled={pending}>
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          {state.error && (
            <p role="alert" className="error">
              {state.error}
            </p>
          )}
        </form>
      ) : (
        <>
          <span className="grow">{name}</span>
          <button type="button" aria-label={`Rename ${name}`} onClick={() => setEditing(true)}>
            Rename
          </button>
          <form action={deleteProject.bind(null, id)}>
            <button type="submit" aria-label={`Delete ${name}`}>
              Delete
            </button>
          </form>
        </>
      )}
    </li>
  );
}
