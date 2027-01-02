// Runs docker compose for the e2e stack, with the egress if there is a Mullvad config for it.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const RELAYS = 'https://api.mullvad.net/www/relays/wireguard/';
const directory = import.meta.dirname;
const config = path.join(directory, 'mullvad.conf');

/**
 * One key can hold one tunnel per Mullvad server. Runs at the same time share the key, so each
 * enters through a random server in the country of the one in the config.
 */
const randomEntry = async () => {
  try {
    const [, address] = /^\s*Endpoint\s*=\s*([\d.]+):/m.exec(readFileSync(config, 'utf8')) ?? [];
    const relays = await (await fetch(RELAYS, { signal: AbortSignal.timeout(20_000) })).json();
    const own = relays.find(relay => relay.ipv4_addr_in === address);
    const choices = relays.filter(
      relay => relay.active && relay.owned && relay.country_code === own?.country_code
    );
    return choices[Math.floor(Math.random() * choices.length)]?.hostname;
  } catch {
    return undefined;
  }
};

const files = ['docker-compose.yml'];
const env = { ...process.env, COMPOSE_DOCKER_CLI_BUILD: '1', DOCKER_BUILDKIT: '1' };
if (existsSync(config)) {
  files.push('docker-compose.egress.yml');
  env.EGRESS_ENTRY ??= (process.argv[2] === 'up' && (await randomEntry())) || '';
  if (env.EGRESS_ENTRY) console.log(`egress entry: ${env.EGRESS_ENTRY}`);
}

const { status } = spawnSync(
  'docker',
  [
    'compose',
    ...files.flatMap(file => ['-f', path.join(directory, file)]),
    ...process.argv.slice(2)
  ],
  { stdio: 'inherit', env }
);
process.exit(status ?? 1);
