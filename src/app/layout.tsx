import './globals.css';

import Link from 'next/link';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { logout } from '@/actions/auth';
import { getEnv } from '@/env';
import { currentUser } from '@/lib/session';

export const metadata: Metadata = {
  title: { default: 'Acme Projects', template: '%s · Acme Projects' },
  description: 'Track projects and invite your team.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <body data-analytics-id={process.env.NEXT_PUBLIC_ANALYTICS_ID}>
        <header>
          <strong>Acme Projects</strong>
          {user ? (
            <>
              <nav aria-label="Main">
                <Link href="/projects">Projects</Link>
                <Link href="/team">Team</Link>
                <Link href="/billing">Billing</Link>
              </nav>
              <span>{user.email}</span>
              <form action={logout}>
                <button type="submit">Sign out</button>
              </form>
            </>
          ) : (
            <nav aria-label="Main">
              <Link href="/login">Log in</Link>
              <Link href="/signup">Sign up</Link>
            </nav>
          )}
        </header>
        {children}
        <footer>
          <small>
            Questions? <a href={`mailto:${getEnv().SUPPORT_EMAIL}`}>Contact support</a>
          </small>
        </footer>
      </body>
    </html>
  );
}
