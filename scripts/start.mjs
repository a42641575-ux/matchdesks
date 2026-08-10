#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const port = process.env.PORT || '3000';
const result = spawnSync(
  'npx',
  ['next', 'start', '--hostname', '0.0.0.0', '--port', String(port)],
  { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' },
);
process.exit(result.status ?? 1);
