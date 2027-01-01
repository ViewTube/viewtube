// Runs docker compose for the e2e stack, with the egress if there is a Mullvad config for it.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const directory = import.meta.dirname;
const files = ['docker-compose.yml'];
if (existsSync(path.join(directory, 'mullvad.conf'))) files.push('docker-compose.egress.yml');

const { status } = spawnSync(
  'docker',
  [
    'compose',
    ...files.flatMap(file => ['-f', path.join(directory, file)]),
    ...process.argv.slice(2)
  ],
  { stdio: 'inherit', env: { ...process.env, COMPOSE_DOCKER_CLI_BUILD: '1', DOCKER_BUILDKIT: '1' } }
);
process.exit(status ?? 1);
