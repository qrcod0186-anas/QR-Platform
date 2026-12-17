import jsQR from 'jsqr';

const DEFAULT_MAX_SCAN_DIMENSION = 720;

/**
 * Pure pixel-buffer QR decoder backed by jsQR.
 * Attempts both normal and inverted contrast QR codes.
 */
export function decodeImageDataWithJsQr(
  data: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return null;
  }

  const decoded = jsQR(data, width, height, {
    inversionAttempts: 'attemptBoth',
  });

  const text = decoded?.data?.trim();
  return text && text.length > 0 ? text : null;
}

/**
 * Captures the current video frame into an offscreen canvas scaled to a bounded dimension
 * for fast, battery-friendly QR decoding on mobile WebViews and desktop browsers.
 */
export function captureVideoFrameToCanvas(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  maxDimension = DEFAULT_MAX_SCAN_DIMENSION
): { width: number; height: number } | null {
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }

  const longestSide = Math.max(video.videoWidth, video.videoHeight);
  const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;
  const targetWidth = Math.max(1, Math.round(video.videoWidth * scale));
  const targetHeight = Math.max(1, Math.round(video.videoHeight * scale));

  if (canvas.width !== targetWidth) {
    canvas.width = targetWidth;
  }
  if (canvas.height !== targetHeight) {
    canvas.height = targetHeight;
  }

  ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
  return { width: targetWidth, height: targetHeight };
}

/**
 * Extracts ImageData from the canvas and decodes any visible QR code.
 */
export function decodeCanvasQr(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): string | null {
  if (width <= 0 || height <= 0) {
    return null;
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  return decodeImageDataWithJsQr(imageData.data, width, height);
}
