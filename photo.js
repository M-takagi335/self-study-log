export const photoWidth = 1600;
export const photoHeight = 1200;

function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('写真を読み込めませんでした。別の写真を選んでください。'));
    image.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}
export { loadImage };

export async function capturePhoto(source) {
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
