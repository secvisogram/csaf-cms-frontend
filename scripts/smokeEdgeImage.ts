import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const image = process.argv[2] ?? 'csaf-cms-edge:local'
const edgePort = process.env.EDGE_PORT ?? '8080'
const origin = process.env.EDGE_ORIGIN ?? `http://localhost:${edgePort}`
const containerName = `csaf-cms-edge-smoke-${process.pid}`
const readyAttempts = 30

function docker(...args: string[]) {
  execFileSync('docker', args, { stdio: ['ignore', 'ignore', 'inherit'] })
}

async function isReady(): Promise<boolean> {
  try {
    return (await fetch(`${origin}/`)).ok
  } catch {
    return false
  }
}

const inventoryDir = await mkdtemp(join(tmpdir(), 'csaf-cms-edge-smoke-'))

try {
  docker('create', '--name', containerName, image)
  docker(
    'cp',
    `${containerName}:/usr/share/nginx/html/secvisogram-editor`,
    join(inventoryDir, 'secvisogram-editor'),
  )
  docker('rm', containerName)

  docker(
    'run',
    '--detach',
    '--name',
    containerName,
    '--publish',
    `${edgePort}:8080`,
    '--env',
    `EDGE_ORIGIN=${origin}`,
    image,
  )

  for (let attempt = 1; !(await isReady()); attempt++) {
    if (attempt === readyAttempts) {
      execFileSync('docker', ['logs', containerName], { stdio: 'inherit' })
      throw new Error(`Edge image did not become ready at ${origin}`)
    }
    await sleep(1000)
  }

  execFileSync('npm run test:smoke -- tests/smoke/edge.spec.ts', {
    stdio: 'inherit',
    env: {
      ...process.env,
      SMOKE_BASE_URL: origin,
      SMOKE_EDITOR_TREE: join(inventoryDir, 'secvisogram-editor'),
    },
    shell: true,
  })
} finally {
  try {
    docker('rm', '--force', containerName)
  } catch {
    // container was never created or is already gone
  }
  await rm(inventoryDir, { recursive: true, force: true })
}
