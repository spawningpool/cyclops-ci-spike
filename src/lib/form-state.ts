export interface FormState {
  error?: string;
  /** Changes on every success so a client component can react to it. */
  ok?: number;
}

export const initialFormState: FormState = {};

export function failure(error: string): FormState {
  return { error };
}

export function success(): FormState {
  return { ok: Date.now() };
}
