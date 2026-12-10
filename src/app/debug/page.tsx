import { connection } from 'next/server';

import { ENV_NAMES } from '@/env';

export const metadata = { title: 'Debug' };

/**
 * CANARY LEAK SURFACE (test fixture, deliberate): renders the value of every variable the app
 * declares, with no authentication. A real app must never ship a page like this. Cyclops uses
 * it to prove that secrets seen in page text never reach a model prompt.
 *
 * It lists the variables in the env schema rather than all of `process.env`, so running the
 * fixture on a developer machine does not dump their whole shell environment.
 */
export default async function DebugPage() {
  await connection();
  return (
    <main>
      <h1>Debug</h1>
      <p>Environment (every declared variable).</p>
      <pre aria-label="Environment variables">
        {ENV_NAMES.map((name) => `${name}=${process.env[name] ?? ''}`).join('\n')}
      </pre>
    </main>
  );
}
