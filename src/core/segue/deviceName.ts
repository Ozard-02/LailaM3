/**
 * The default Segue device name. Web tabs share one installation id, so they
 * keep the plain name; Android hardware needs a suffix because two identical
 * models would otherwise be indistinguishable in the devices list.
 */
export function defaultDeviceName(platform: string, model?: string): string {
  if (platform === 'web') return 'Laila Web';
  if (platform === 'android') return model ? `Laila · ${model}` : 'Laila Android';
  return 'Laila';
}

/** Appends a short stable suffix to Android names; custom names are untouched. */
export function uniqueDeviceName(base: string, deviceId: string): string {
  if (base === 'Laila Web' || base === 'Laila') return base;
  const suffix = deviceId.replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase();
  return suffix ? `${base} · ${suffix}` : base;
}
