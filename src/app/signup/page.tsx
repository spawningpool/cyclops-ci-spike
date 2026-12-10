import Link from 'next/link';
import { redirect } from 'next/navigation';

import { signup } from '@/actions/auth';
import { AuthForm } from '@/components/auth-form';
import { currentUser } from '@/lib/session';

export const metadata = { title: 'Sign up' };

export default async function SignupPage() {
  if (await currentUser()) redirect('/projects');
  return (
    <main>
      <h1>Create your account</h1>
      <AuthForm
        action={signup}
        submitLabel="Create account"
        withName
        passwordHint="At least 8 characters."
      />
      <p>
        Already registered? <Link href="/login">Log in</Link>
      </p>
    </main>
  );
}
