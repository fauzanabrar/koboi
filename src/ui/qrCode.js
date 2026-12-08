/**
 * Offline SVG QR code renderer powered by bundled vendor/qrcode.mjs.
 */
import qrcode from '../../vendor/qrcode.mjs';

/** Renders a clean black-on-white SVG QR code inside `containerEl`. */
export function renderQrCode(containerEl, text) {
  if (!containerEl) return;
  if (!text) {
    containerEl.innerHTML = '';
    return;
  }

  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    containerEl.innerHTML = svg;
    const svgEl = containerEl.querySelector('svg');
    if (svgEl) {
      svgEl.setAttribute('class', 'w-full h-full');
    }
  } catch {
    containerEl.textContent = text;
  }
}
