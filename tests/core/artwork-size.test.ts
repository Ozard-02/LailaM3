import { describe, expect, it } from 'vitest';
import { coverRequestSize } from '@/ui/artwork-size';

describe('coverRequestSize', () => {
  it('rounds 2x requests up to standard buckets', () => {
    expect(coverRequestSize(56, false)).toBe(128);
    expect(coverRequestSize(347.5, false)).toBe(768);
  });

  it('asks for the exact laid-out 1x size in performance mode', () => {
    expect(coverRequestSize(56, true)).toBe(56);
    expect(coverRequestSize(347.5, true)).toBe(348);
  });

  it('keeps small card-width jitter on the same URL in normal mode', () => {
    expect(coverRequestSize(171, false)).toBe(384);
    expect(coverRequestSize(166, false)).toBe(384);
  });

  it('never requests a zero-pixel cover', () => {
    expect(coverRequestSize(0, false)).toBe(1);
    expect(coverRequestSize(0, true)).toBe(1);
  });
});
