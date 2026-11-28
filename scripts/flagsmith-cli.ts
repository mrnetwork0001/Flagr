/**
 * `npm run flagsmith:cli -- <args>` runs the real Flagsmith CLI with this project's local
 * credentials loaded (from `.flagsmith-local/flagsmith.env`, written by the bootstrap).
 * It is a convenience wrapper only: `source .flagsmith-local/flagsmith.env && flagsmith <args>`
 * does the same thing.
 */
import { spawn } from 'node:child_process';
import { FLAGSMITH_BIN, buildCliEnv } from '../src/flagsmith/cli.js';

const env = buildCliEnv();
// The wrapper is for people at a terminal, so leave prompts on.
delete env.FLAGSMITH_NO_INPUT;

const child = spawn(FLAGSMITH_BIN, process.argv.slice(2), { stdio: 'inherit', env });
child.on('error', (err) => {
  process.stderr.write(
    (err as NodeJS.ErrnoException).code === 'ENOENT'
      ? 'The Flagsmith CLI is not installed. Install v2: brew install Flagsmith/tap/flagsmith\n'
      : `${err.message}\n`
  );
  process.exit(127);
});
child.on('exit', (code) => process.exit(code ?? 1));
