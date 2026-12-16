import { Platform } from 'react-native';

// Pick image files on the web build. `camera: true` adds the HTML5 `capture`
// attribute so mobile opens the camera DIRECTLY (one shot); otherwise the OS
// sheet offers gallery/files (and camera as an option). Native returns [].
export function pickImages(opts?: { camera?: boolean }): Promise<File[]> {
  return new Promise((resolve) => {
    if (Platform.OS !== 'web') return resolve([]);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (opts?.camera) {
      input.setAttribute('capture', 'environment');
      input.multiple = false; // camera captures one at a time
    } else {
      input.multiple = true;
    }
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}
