import { execFileSync } from 'node:child_process'
import { rm } from 'node:fs/promises'

execFileSync('react-router build', { stdio: 'inherit', shell: true })

await rm('build/client/secvisogram-mock', { recursive: true, force: true })
