export const landscapeAspect = 4 / 3;
export const portraitAspect = 3 / 4;

export async function decodeImage(url) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    if (image.naturalWidth && image.naturalHeight) return image;
  } catch {
    // Treat incomplete or undecodable images as unavailable.
  }
  throw new Error('写真を読み込めませんでした。別の写真を選んでください。');
}

export async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await decodeImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function capturePhoto(source, aspect = landscapeAspect) {
  const photoWidth = aspect < 1 ? 1200 : 1600;
  const photoHeight = aspect < 1 ? 1600 : 1200;
  const sw = source.videoWidth || source.naturalWidth;
  const sh = source.videoHeight || source.naturalHeight;
  if (!sw || !sh) throw new Error('写真の準備ができていません。もう一度お試しください。');
  const canvas = document.createElement('canvas');
  canvas.width = photoWidth;
  canvas.height = photoHeight;
  const scale = Math.max(photoWidth / sw, photoHeight / sh);
  const width = photoWidth / scale;
  const height = photoHeight / scale;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, photoWidth, photoHeight);
  context.drawImage(source, (sw - width) / 2, (sh - height) / 2, width, height,
    0, 0, photoWidth, photoHeight);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('写真を処理できませんでした。もう一度お試しください。'));
    }, 'image/jpeg', 0.85);
  });
}
