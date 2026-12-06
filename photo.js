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

export function snapshotPhoto(source) {
  // drawImage uses the browser's decoded EXIF orientation.
  const width = source.videoWidth || source.naturalWidth;
  const height = source.videoHeight || source.naturalHeight;
  if (!width || !height) throw new Error('写真の準備ができていません。もう一度お試しください。');
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function drawRotatedPhoto(source, preview, turns) {
  const sideways = turns % 2 !== 0;
  preview.width = sideways ? source.height : source.width;
  preview.height = sideways ? source.width : source.height;
  const context = preview.getContext('2d', { alpha: false });
  context.translate(preview.width / 2, preview.height / 2);
  context.rotate(turns * Math.PI / 2);
  context.drawImage(source, -source.width / 2, -source.height / 2);
}

export function encodePhoto(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('写真を処理できませんでした。もう一度お試しください。'));
    }, 'image/jpeg', 0.85);
  });
}
