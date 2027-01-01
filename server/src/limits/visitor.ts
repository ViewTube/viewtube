import { isIPv6 } from 'node:net';
import { ViewTubeRequest } from 'server/common/viewtube-request';

export interface Visitor {
  id: string;
  hasAccount: boolean;
}

/** One connection usually gets a whole /64 of IPv6 addresses, so that counts as one address. */
const addressGroup = (ip: string): string => {
  const address = ip.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!isIPv6(address)) return address;

  const [start, end] = address.split('::').map(part => part.split(':').filter(Boolean));
  const zeros = Array<string>(8 - start.length - (end?.length ?? 0)).fill('0');

  return [...start, ...zeros, ...(end ?? [])]
    .slice(0, 4)
    .map(group => parseInt(group, 16).toString(16))
    .join(':');
};

export const visitorOf = ({ user, ip }: ViewTubeRequest): Visitor =>
  user
    ? { id: `account:${user.id}`, hasAccount: true }
    : { id: `address:${addressGroup(ip)}`, hasAccount: false };
