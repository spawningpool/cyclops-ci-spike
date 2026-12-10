import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  // Next 16 writes an AGENTS.md on first run; the fixture does not ship one.
  agentRules: false,
};

export default config;
