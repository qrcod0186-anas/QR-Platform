/**
 * Deterministic visual fingerprint generator derived strictly from an existing
 * `visitor_device_id`. Uses pure synchronous 32-bit salted FNV-1a + Murmur3
 * finalizer hashing (128 bits total) with zero Canvas, Audio, IP, device info,
 * or network calls.
 *
 * IMPORTANT:
 * - This is strictly a visual aid for distinguishing recurring visitors inside
 *   a card owner's alert list. It is NOT a new identity system and NOT proof of
 *   a real person's identity.
 */

export interface VisitorFingerprintPattern {
  /** Internal deterministic signature string for equality checks (do not render raw IDs). */
  signature: string;
  primaryColor: string;
  secondaryColor: string;
  surfaceColor: string;
  borderColor: string;
  /** 5x5 boolean grid with horizontal mirror symmetry (same across devices & browsers). */
  grid: boolean[][];
  /** Slight visual shape variation derived from hash bits. */
  cellShape: 'rounded' | 'circle' | 'diamond';
}

function fmix32(h: number): number {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

function hashSeeded32(input: string, seed: number): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return fmix32(hash ^ input.length);
}

/**
 * Computes a stable, browser-independent 128-bit visual fingerprint pattern
 * purely from `visitorDeviceId`.
 */
export function generateVisitorFingerprint(
  visitorDeviceId: string
): VisitorFingerprintPattern {
  const normalized = visitorDeviceId.trim();
  const h1 = hashSeeded32(normalized, 0x517cc1b7);
  const h2 = hashSeeded32(normalized, 0x27220a95);
  const h3 = hashSeeded32(normalized, 0x9e3779b9);
  const h4 = hashSeeded32(normalized, 0x85ebca77);

  // High-contrast hues tuned for dark obsidian card surfaces
  const primaryHue = h1 % 360;
  const hueOffset = 65 + (h2 % 140); // 65..204 deg separation
  const secondaryHue = (primaryHue + hueOffset) % 360;

  const primarySat = 64 + ((h1 >>> 10) % 16); // 64..79%
  const primaryLight = 56 + ((h1 >>> 16) % 12); // 56..67%

  const secondarySat = 60 + ((h2 >>> 10) % 18); // 60..77%
  const secondaryLight = 60 + ((h2 >>> 16) % 12); // 60..71%

  const primaryColor = `hsl(${primaryHue}, ${primarySat}%, ${primaryLight}%)`;
  const secondaryColor = `hsl(${secondaryHue}, ${secondarySat}%, ${secondaryLight}%)`;
  const surfaceColor = `hsl(${primaryHue}, 32%, 12%)`;
  const borderColor = `hsla(${primaryHue}, ${primarySat}%, ${primaryLight}%, 0.42)`;

  // Symmetric 5x5 grid: 3 left/center columns x 5 rows = 15 independent bits
  const grid: boolean[][] = [];
  let filledCount = 0;
  for (let row = 0; row < 5; row += 1) {
    const rowCells: boolean[] = [false, false, false, false, false];
    for (let col = 0; col < 3; col += 1) {
      const bitIndex = row * 3 + col;
      const isFilled = ((h3 >>> bitIndex) & 1) === 1;
      rowCells[col] = isFilled;
      rowCells[4 - col] = isFilled;
      if (isFilled) {
        filledCount += col === 2 ? 1 : 2;
      }
    }
    grid.push(rowCells);
  }

  // Guarantee recognizable visual density (never blank or overly solid)
  if (filledCount < 6) {
    grid[1][1] = true;
    grid[1][3] = true;
    grid[2][2] = true;
    grid[3][1] = true;
    grid[3][3] = true;
    grid[0][2] = true;
  } else if (filledCount > 19) {
    grid[0][0] = false;
    grid[0][4] = false;
    grid[4][0] = false;
    grid[4][4] = false;
    grid[2][1] = false;
    grid[2][3] = false;
  }

  const shapeBucket = h4 % 3;
  const cellShape: VisitorFingerprintPattern['cellShape'] =
    shapeBucket === 0 ? 'rounded' : shapeBucket === 1 ? 'circle' : 'diamond';

  const signature = [h1, h2, h3, h4]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('-');

  return {
    signature,
    primaryColor,
    secondaryColor,
    surfaceColor,
    borderColor,
    grid,
    cellShape,
  };
}
