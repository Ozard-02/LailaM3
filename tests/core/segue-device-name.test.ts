import { describe, expect, it } from 'vitest';
import { defaultDeviceName, uniqueDeviceName } from '@/core/segue/deviceName';

describe('Segue device names', () => {
  it('gives two identical Android models distinct stable names', () => {
    const base = defaultDeviceName('android', 'SM-X730');

    expect(uniqueDeviceName(base, '11111111-1111-1111-1111-aaaa')).toBe(
      'Laila · SM-X730 · AAAA',
    );
    expect(uniqueDeviceName(base, '11111111-1111-1111-1111-bbbb')).toBe(
      'Laila · SM-X730 · BBBB',
    );
  });

  it('keeps web and fallback names plain', () => {
    expect(defaultDeviceName('web')).toBe('Laila Web');
    expect(uniqueDeviceName('Laila Web', 'device-1234')).toBe('Laila Web');
    expect(defaultDeviceName('ios')).toBe('Laila');
    expect(uniqueDeviceName('Laila', 'device-1234')).toBe('Laila');
  });

  it('uses a generic Android name and suffix when the model is missing', () => {
    expect(defaultDeviceName('android')).toBe('Laila Android');
    expect(uniqueDeviceName('Laila Android', 'device-1234')).toBe(
      'Laila Android · 1234',
    );
  });

  it('does not append an empty suffix', () => {
    expect(uniqueDeviceName('Laila · SM-X730', '----')).toBe('Laila · SM-X730');
  });
});
