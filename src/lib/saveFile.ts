/** iPhone and iPad. An iPad calls itself a Mac, but no Mac has a touch screen. */
export const isAppleTouch = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** Hand a file to the person. False if they backed out. */
export async function saveFile(bytes: Uint8Array<ArrayBuffer>, name: string): Promise<boolean> {
  const file = new File([bytes], name, { type: 'application/octet-stream' });
  // Opened from an iPad's home screen there is no download list, so the share sheet does it: Save to Files.
  if (isAppleTouch && window.matchMedia('(display-mode: standalone)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return false;
      // Refused for another reason: try the ordinary way.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Safari starts the download late and fails if the address is already gone.
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
