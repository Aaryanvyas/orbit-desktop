import type { PhoneHealth, PhoneStatus } from '../shared';

export function phoneDot(status?: PhoneStatus): PhoneHealth {
  if (status?.devices?.some(device => device.connected)) return { status: 'paired' };
  return { status: status?.listening ? 'running' : 'unreachable' };
}
