function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** ponytail: population stdev of luma, not a Laplacian. Upgrade path is a real sharpness metric once a server-side decoder exists. */
export function frameStats(
  rgba: Uint8Array,
  width: number,
  height: number,
): { brightness: number; sharpness: number } | null {
  const count = width * height;
  if (width < 1 || height < 1 || rgba.length !== count * 4) return null;
  const values: number[] = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const y = luma(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    values.push(y);
    sum += y;
  }
  const mean = sum / count;
  let sq = 0;
  for (const y of values) sq += (y - mean) ** 2;
  const stdev = Math.sqrt(sq / count);
  return { brightness: (mean / 255) * 100, sharpness: (stdev / 255) * 100 };
}