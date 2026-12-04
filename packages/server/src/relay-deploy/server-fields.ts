import { isIP } from 'node:net';

const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const hostNamePattern = new RegExp(`^(?=.{1,253}$)${label}(?:\\.${label})*$`);
const domainPattern = new RegExp(`^(?=.{1,253}$)${label}(?:\\.${label})+$`);
const sshUserPattern = /^[a-z_][a-z0-9_-]{0,31}$/;

export function isServerAddress(text: string): boolean {
  return isIP(text) !== 0 || hostNamePattern.test(text.toLowerCase());
}

export function isDomainName(text: string): boolean {
  return domainPattern.test(text);
}

export function isSshUser(text: string): boolean {
  return sshUserPattern.test(text);
}
