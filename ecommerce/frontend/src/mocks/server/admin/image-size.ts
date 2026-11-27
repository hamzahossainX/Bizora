export function imageSize(
  bytes: Uint8Array,
  contentType: string,
): { width: number; height: number } | null {
  try {
    if (contentType === 'image/png' || (bytes[0] === 0x89 && bytes[1] === 0x50)) {
      if (bytes.length < 24) return null;
      const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
      const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
      if (width > 0 && height > 0) {
        return { width, height };
      }
    }

    if (contentType === 'image/jpeg' || (bytes[0] === 0xff && bytes[1] === 0xd8)) {
      let offset = 2;
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) break;
        while (bytes[offset] === 0xff) offset++;
        if (offset >= bytes.length) break;
        const marker = bytes[offset++];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          if (offset + 7 > bytes.length) break;
          offset += 2; // skip length
          offset += 1; // skip precision
          const height = (bytes[offset] << 8) | bytes[offset + 1];
          offset += 2;
          const width = (bytes[offset] << 8) | bytes[offset + 1];
          if (width > 0 && height > 0) {
            return { width, height };
          }
          break;
        }
        if (offset + 1 >= bytes.length) break;
        const length = (bytes[offset] << 8) | bytes[offset + 1];
        offset += length;
      }
    }

    if (contentType === 'image/webp') {
      if (bytes.length >= 30) {
        const riff = String.fromCharCode(...bytes.slice(0, 4));
        const webp = String.fromCharCode(...bytes.slice(8, 12));
        if (riff === 'RIFF' && webp === 'WEBP') {
          const type = String.fromCharCode(...bytes.slice(12, 16));
          if (type === 'VP8 ') {
            const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
            const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
            return { width, height };
          }
          if (type === 'VP8L') {
            const b0 = bytes[21],
              b1 = bytes[22],
              b2 = bytes[23],
              b3 = bytes[24];
            const width = 1 + (((b1 & 0x3f) << 8) | b0);
            const height = 1 + (((b3 & 0xf) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
            return { width, height };
          }
          if (type === 'VP8X') {
            const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
            const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
            return { width, height };
          }
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}
