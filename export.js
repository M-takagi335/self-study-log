import { loadTimeFont, movieDuration, movieTimeLabels, prepareMovie, renderMovieAt } from './movie.js?v=20261206-type';

const fps = 30;
const formats = [
  { mime: 'video/mp4;codecs=avc1', label: 'MP4（H.264）', extension: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.424028', label: 'MP4（H.264）', extension: 'mp4' },
  { mime: 'video/mp4', label: 'MP4（H.264）', extension: 'mp4' },
  { mime: 'video/webm;codecs=vp8', label: 'WebM（VP8）', extension: 'webm' },
  { mime: 'video/webm;codecs=vp9', label: 'WebM（VP9）', extension: 'webm' },
];

function supportedFormats() {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return [];
  return formats.filter(format => MediaRecorder.isTypeSupported(format.mime));
}

export function canExportMovie() {
  return supportedFormats().length > 0;
}

async function verifyFormat(blob, format) {
  if (format.extension === 'webm') {
    const bytes = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  // Confirm the container and AVC configuration, including when Safari only accepts bare video/mp4.
  const head = await blob.slice(0, 1024 * 1024).text();
  if (head.slice(4, 8) !== 'ftyp') return false;
  if (head.includes('avcC')) return true;
  return (await blob.slice(-1024 * 1024).text()).includes('avcC');
}

function record(canvas, render, duration, format, signal, onProgress) {
  const stream = canvas.captureStream(fps);
  let recorder;
  let animation;
  let watchdog;
  let cancel;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: format.mime,
      videoBitsPerSecond: Math.max(1_000_000, Math.round(canvas.width * canvas.height * 3)),
    });
    return new Promise((resolve, reject) => {
      const chunks = [];
      let finishing = false;
      let start;
      let previousFrame = -1;

      cancel = () => reject(signal.reason ?? new DOMException('中止', 'AbortError'));
      signal.addEventListener('abort', cancel, { once: true });
      if (signal.aborted) return cancel();
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = event => reject(event.error ?? new Error('エンコードに失敗しました。'));
      recorder.onstop = () => {
        if (!finishing || !chunks.length) {
          reject(new Error('動画を最後まで生成できませんでした。'));
          return;
        }
        resolve(new Blob(chunks, { type: 'video/' + format.extension }));
      };
      const tick = now => {
        try {
          const elapsed = Math.max(0, now - start);
          const index = Math.floor(elapsed * fps / 1000);
          if (elapsed >= duration) {
            finishing = true;
            recorder.stop();
            return;
          }
          if (index !== previousFrame) {
            render(elapsed);
            previousFrame = index;
            onProgress(Math.floor(elapsed / duration * 100));
          }
          animation = requestAnimationFrame(tick);
        } catch (error) {
          reject(error);
        }
      };
      watchdog = setTimeout(() => reject(new Error('動画の生成がタイムアウトしました。')), duration + 5000);
      start = performance.now();
      recorder.start();
      tick(start);
    }).finally(cleanup);
  } catch (error) {
    cleanup();
    throw error;
  }

  function cleanup() {
    clearTimeout(watchdog);
    cancelAnimationFrame(animation);
    signal.removeEventListener('abort', cancel);
    if (recorder) {
      recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* The recorder may already be stopping. */ }
      }
    }
    stream.getTracks().forEach(track => track.stop());
  }
}

export async function exportMovie(photos, work, { signal, onProgress }) {
  const available = supportedFormats();
  if (!available.length) throw new Error('このブラウザは動画の書き出しに対応していません。');
  const labels = movieTimeLabels(work);
  if (labels) await loadTimeFont();
  if (signal.aborted) throw signal.reason;
  const canvas = document.createElement('canvas');
  const prepared = prepareMovie(canvas, ...photos, { longEdge: 1920, shortEdge: 1080, even: true });
  const render = elapsed => renderMovieAt(canvas, ...prepared, work.effect, work.timing, elapsed, labels);
  const duration = movieDuration(work.timing);
  try {
    for (const format of available) {
      if (signal.aborted) throw signal.reason;
      onProgress(0);
      try {
        render(0);
        const blob = await record(canvas, render, duration, format, signal, onProgress);
        if (signal.aborted) throw signal.reason;
        if (await verifyFormat(blob, format)) return { blob, ...format };
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    throw new Error('動画を生成できませんでした。この画面を開いたまま、もう一度お試しください。');
  } finally {
    for (const surface of [canvas, ...prepared]) surface.width = surface.height = 0;
  }
}
