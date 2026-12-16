/**
 * Runs Vitest from the folder's true path.
 *
 * Windows terminals (VS Code's included) often open with a lowercase drive letter. Vitest then loads itself twice,
 * once as c:\ and once as C:\, and every file fails with "failed to find the current suite".
 */
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = realpathSync.native(fileURLToPath(new URL('..', import.meta.url))).replace(/^[a-z]:/, (d) => d.toUpperCase())
// Tests that make and hear a whole tune take seconds, and more than the usual five on a busy machine.
const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--testTimeout=60000', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' })
process.exit(run.status ?? 1)
