import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

// Runs `docker compose` for the csaf-cms-backend development stack with the
// edge overlay. Usage: npm run compose:local -- [--backend-dir=<dir>] <compose args>
const frontendDir = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)

let backendDir = resolve(frontendDir, '../csaf-cms-backend')
const backendFlag = args[0]?.match(/^--backend-dir=(.+)$/)
if (backendFlag) {
  backendDir = resolve(backendFlag[1]!)
  args.shift()
}

try {
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      resolve(backendDir, 'docker/compose.yaml'),
      '-f',
      resolve(frontendDir, 'edge/compose.local.yaml'),
      ...args,
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, CSAF_CMS_FRONTEND_DIR: frontendDir },
    },
  )
} catch (error) {
  process.exitCode = (error as { status?: number }).status ?? 1
}
