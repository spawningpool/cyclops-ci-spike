import Link from 'next/link';
import { redirect } from 'next/navigation';

import { login } from '@/actions/auth';
import { AuthForm } from '@/components/auth-form';
import { currentUser } from '@/lib/session';

export const metadata = { title: 'Log in' };

export default async function LoginPage() {
  if (await currentUser()) redirect('/projects');
  return (
    <main>
      <h1>Log in</h1>
      <AuthForm action={login} submitLabel="Sign in" />
      <p>
        New here? <Link href="/signup">Create an account</Link>
      </p>
    </main>
  );
}
