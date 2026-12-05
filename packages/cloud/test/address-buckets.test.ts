import { describe, expect, it } from 'vitest';
import { rateLimitBucketOf, wideBucketOf } from '../src/address-buckets.ts';

describe('rate-limit buckets of client addresses', () => {
  it('keep an IPv4 address as it is', () => {
    expect(rateLimitBucketOf('203.0.113.7')).toBe('203.0.113.7');
  });

  it('count an IPv4-mapped IPv6 address as its IPv4 address', () => {
    expect(rateLimitBucketOf('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitBucketOf('::FFFF:203.0.113.7')).toBe('203.0.113.7');
  });

  it('put every IPv6 address of one /64 in the same bucket', () => {
    const bucket = rateLimitBucketOf('2001:db8::1');
    expect(bucket).toBe('2001:db8:0:0::/64');
    for (const address of [
      '2001:db8::2',
      '2001:0db8:0000:0000:ffff:ffff:ffff:ffff',
      '2001:DB8::abcd:1',
      '2001:db8:0:0:1:2:3:4',
      '2001:db8::1.2.3.4',
      '2001:db8::1%eth0',
    ]) {
      expect(rateLimitBucketOf(address)).toBe(bucket);
    }
  });

  it('separate IPv6 addresses of different /64 networks', () => {
    expect(rateLimitBucketOf('2001:db8:0:1::1')).toBe('2001:db8:0:1::/64');
    expect(rateLimitBucketOf('::1')).toBe('0:0:0:0::/64');
  });

  it('leave something that is not an address as it is', () => {
    expect(rateLimitBucketOf('')).toBe('');
  });
});

describe('the wider rate-limit buckets', () => {
  it('group IPv4 addresses by /24', () => {
    expect(wideBucketOf('203.0.113.7')).toBe('203.0.113.0/24');
    expect(wideBucketOf('203.0.113.250')).toBe('203.0.113.0/24');
    expect(wideBucketOf('::ffff:203.0.113.7')).toBe('203.0.113.0/24');
    expect(wideBucketOf('203.0.114.1')).toBe('203.0.114.0/24');
  });

  it('group IPv6 addresses by /48', () => {
    expect(wideBucketOf('2001:db8:5::1')).toBe('2001:db8:5::/48');
    expect(wideBucketOf('2001:db8:5:ffff::1')).toBe('2001:db8:5::/48');
    expect(wideBucketOf('2001:db8:6::1')).toBe('2001:db8:6::/48');
  });

  it('leave something that is not an address as it is', () => {
    expect(wideBucketOf('')).toBe('');
  });
});

describe('IPv4 addresses written as IPv6', () => {
  it('count as their IPv4 address in any spelling', () => {
    for (const address of ['::ffff:c000:201', '::FFFF:192.0.2.1', '0:0:0:0:0:ffff:c000:0201']) {
      expect(rateLimitBucketOf(address)).toBe('192.0.2.1');
      expect(wideBucketOf(address)).toBe('192.0.2.0/24');
    }
  });
});
