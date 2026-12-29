export interface OutputDevice {
  id: string;
  label: string;
}

/** Empty id means "whatever the system is using". */
export const SYSTEM_OUTPUT = '';

type OutputPickerDevices = MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> };

export function canPickOutputs(): boolean {
  return (
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype &&
    Boolean(navigator.mediaDevices?.enumerateDevices)
  );
}

/** Firefox has its own speaker prompt, so it never needs the microphone. */
export function hasOutputPrompt(): boolean {
  return typeof (navigator.mediaDevices as OutputPickerDevices | undefined)?.selectAudioOutput === 'function';
}

export function toOutputs(devices: Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[]): OutputDevice[] {
  const seen = new Set<string>();
  return devices
    .filter((d) => d.kind === 'audiooutput' && d.label && !['', 'default', 'communications'].includes(d.deviceId))
    .filter((d) => (seen.has(d.deviceId) ? false : Boolean(seen.add(d.deviceId))))
    .map((d) => ({ id: d.deviceId, label: d.label }));
}

export async function listOutputs(): Promise<OutputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  return toOutputs(await navigator.mediaDevices.enumerateDevices());
}

/** Ask for permission and return the outputs we may use. Call from a click. */
export async function requestOutputs(known: OutputDevice[] = []): Promise<OutputDevice[]> {
  const media = navigator.mediaDevices as OutputPickerDevices;
  if (hasOutputPrompt()) {
    const picked = await media.selectAudioOutput!();
    const merged = [...known, { id: picked.deviceId, label: picked.label || 'Selected output' }, ...(await listOutputs())];
    return merged.filter((d, i) => merged.findIndex((other) => other.id === d.id) === i);
  }
  const already = await listOutputs();
  if (already.length > 1) return already;
  // Other browsers only reveal speakers and headphones after a microphone grant.
  // Read the list while the grant is active, then release the mic at once: holding
  // it open also forces many Bluetooth headsets into low-quality call mode.
  const stream = await media.getUserMedia({ audio: true });
  try {
    return await listOutputs();
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

export function guessHeadphones(devices: OutputDevice[]): OutputDevice | undefined {
  return devices.find((d) => /head|airpod|earpod|ear|buds|usb/i.test(d.label) && !/speaker/i.test(d.label));
}

export function guessRoom(devices: OutputDevice[], headphonesId?: string): OutputDevice | undefined {
  const others = devices.filter((d) => d.id !== headphonesId);
  return others.find((d) => /speaker/i.test(d.label)) ?? others[0];
}

export function describeOutputError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError') return 'The browser blocked access. Allow it in the site settings, then try again.';
  if (name === 'NotFoundError') return 'That device is no longer available. Find your devices again.';
  if (name === 'AbortError') return 'The browser could not switch to that device. Try again.';
  return error instanceof Error && error.message ? error.message : 'Could not connect that output.';
}
