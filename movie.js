export const effects = {
  fade: 'フェード',
  'slide-left': 'スライド・左',
  'slide-right': 'スライド・右',
  'slide-up': 'スライド・上',
  wipe: 'ワイプ',
  'page-turn': 'ページめくり',
  zoom: 'ズーム',
  cube: 'キューブ',
  mosaic: 'モザイク',
  blinds: 'ブラインド',
  'circle-wipe': '円形ワイプ',
  'clock-wipe': 'クロックワイプ',
  curtain: 'カーテン',
};

export const timing = { start: 1500, transition: 2000, end: 1500 };
export const timeDisplays = { none: 'なし', clock: '時刻', elapsed: '経過時間' };
export const defaultTimeDisplay = 'elapsed';
const clockFormat = new Intl.DateTimeFormat('ja-JP', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const timeFontFamily = '"AidaFrameTime", ui-monospace, monospace';
let timeFont;

export function loadTimeFont() {
  if (typeof FontFace === 'undefined' || !document.fonts) return;
  timeFont ??= (async () => {
    const url = new URL('./fonts/dm-mono-medium.woff2', import.meta.url);
    const face = new FontFace('AidaFrameTime', 'url("' + url.href + '")', { weight: '500' });
    await face.load();
    document.fonts.add(face);
  })().catch(() => { /* The time label remains legible in the local monospace fallback. */ });
  return timeFont;
}
const clamp = value => Math.min(1, Math.max(0, value));
const ease = value => value * value * (3 - 2 * value);

export function workTimeDisplay(work) {
  return Object.prototype.hasOwnProperty.call(timeDisplays, work.timeDisplay) ? work.timeDisplay : 'none';
}

export function movieTimeLabels(work) {
  const mode = workTimeDisplay(work);
  if (mode === 'none' || !Number.isFinite(work.startAt) || !Number.isFinite(work.endAt)) return null;
  if (mode === 'clock') return { start: clockFormat.format(work.startAt), end: clockFormat.format(work.endAt) };

  const seconds = Math.max(0, Math.floor((work.endAt - work.startAt) / 1000));
  if (seconds < 60) return { end: '+' + seconds + 's' };
  const totalMinutes = Math.floor(seconds / 60);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  const parts = [];
  if (days) parts.push(days + 'd');
  if (hours) parts.push(hours + 'h');
  if (minutes) parts.push(minutes + 'm');
  return { end: '+' + parts.join(' ') };
}

export function prepareMovie(canvas, startPhoto, endPhoto, { longEdge = 800, shortEdge = longEdge, even = false } = {}) {
  const width = startPhoto.naturalWidth;
  const height = width === startPhoto.naturalHeight ? width * 3 / 4 : startPhoto.naturalHeight;
  const scale = Math.min(1, longEdge / Math.max(width, height), shortEdge / Math.min(width, height));
  const dimension = value => even ? Math.max(2, 2 * Math.floor(value / 2)) : Math.max(1, Math.round(value));
  canvas.width = dimension(width * scale);
  canvas.height = dimension(height * scale);

  // Fit both photos once so every effect samples the same coordinate system.
  return [startPhoto, endPhoto].map(photo => {
    const fitted = document.createElement('canvas');
    fitted.width = canvas.width;
    fitted.height = canvas.height;
    const context = fitted.getContext('2d', { alpha: false });
    const ratio = Math.min(fitted.width / photo.naturalWidth, fitted.height / photo.naturalHeight);
    const width = photo.naturalWidth * ratio;
    const height = photo.naturalHeight * ratio;
    context.fillStyle = '#202823';
    context.fillRect(0, 0, fitted.width, fitted.height);
    context.drawImage(photo, (fitted.width - width) / 2, (fitted.height - height) / 2, width, height);
    return fitted;
  });
}

export const movieDuration = ({ start, transition, end }) => start + transition + end;

export function renderMovieAt(canvas, before, after, effect, { start, transition }, elapsed, labels) {
  const progress = (elapsed - start) / transition;
  frame(canvas, before, after, effect, progress);
  if (!labels) return;

  // Keep a single label anchored in the frame, even when the photos move or rotate.
  const first = progress < 0.5;
  const text = first ? labels.start : labels.end;
  const opacity = ease(clamp(first ? (0.5 - progress) / 0.35 : (progress - 0.5) / 0.35));
  if (!text || !opacity) return;

  const context = canvas.getContext('2d', { alpha: false });
  const unit = Math.min(canvas.width, canvas.height);
  const fontSize = unit * 0.051;
  const inset = unit * 0.046;
  context.save();
  context.globalAlpha = opacity;
  context.font = '500 ' + fontSize + 'px ' + timeFontFamily;
  context.textBaseline = 'bottom';
  context.lineJoin = 'round';
  context.lineWidth = Math.max(0.5, fontSize * 0.085);
  context.strokeStyle = 'rgba(0, 0, 0, 0.65)';
  context.fillStyle = '#fff';
  context.shadowColor = 'rgba(0, 0, 0, 0.65)';
  context.shadowBlur = fontSize * 0.18;
  context.shadowOffsetY = fontSize * 0.05;
  context.strokeText(text, inset, canvas.height - inset);
  context.fillText(text, inset, canvas.height - inset);
  context.restore();
}

export function frame(canvas, before, after, effect, progress) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const { width: w, height: h } = canvas;
  const draw = (image, x = 0, y = 0, width = w, height = h) => ctx.drawImage(image, x, y, width, height);
  const cut = (image, x, y, width, height) => {
    if (width <= 0 || height <= 0) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    draw(image);
    ctx.restore();
  };
  if (progress <= 0) return draw(before);
  if (progress >= 1) return draw(after);
  const t = ease(progress);
  switch (effect) {
    case 'slide-left':
    case 'slide-right': {
      const direction = effect === 'slide-left' ? -1 : 1;
      const x = Math.round(direction * t * w);
      draw(before, x);
      draw(after, x - direction * w);
      break;
    }
    case 'slide-up': {
      const y = Math.round(t * h);
      draw(before, 0, -y);
      draw(after, 0, h - y);
      break;
    }
    case 'wipe':
      draw(before);
      cut(after, 0, 0, w * t, h);
      break;
    case 'circle-wipe':
    case 'clock-wipe': {
      draw(before);
      const radius = Math.hypot(w, h) / 2;
      ctx.save();
      ctx.beginPath();
      if (effect === 'circle-wipe') {
        ctx.arc(w / 2, h / 2, radius * t, 0, Math.PI * 2);
      } else {
        ctx.moveTo(w / 2, h / 2);
        ctx.arc(w / 2, h / 2, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t);
        ctx.closePath();
      }
      ctx.clip();
      draw(after);
      ctx.restore();
      break;
    }
    case 'curtain': {
      draw(after);
      const shift = Math.round(w * t / 2);
      // Slide each half of the outgoing photo away from the seam.
      const half = Math.floor(w / 2);
      ctx.drawImage(before, 0, 0, half, h, -shift, 0, half, h);
      ctx.drawImage(before, half, 0, w - half, h, half + shift, 0, w - half, h);
      break;
    }
    case 'page-turn': {
      draw(after);
      const edge = w * (1 - t);
      const fold = Math.min(edge, w - edge, w * 0.22);
      cut(before, 0, 0, edge - fold, h);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(edge - fold, 0);
      ctx.lineTo(edge, h * 0.08 * Math.sin(t * Math.PI));
      ctx.lineTo(edge + fold * 0.45, h);
      ctx.lineTo(edge - fold, h);
      ctx.closePath();
      ctx.clip();
      const shade = ctx.createLinearGradient(edge - fold, 0, edge + fold, 0);
      shade.addColorStop(0, '#353839');
      shade.addColorStop(0.55, '#ede8d9');
      shade.addColorStop(1, '#77736b');
      ctx.fillStyle = shade;
      ctx.fillRect(edge - fold, 0, fold * 2, h);
      ctx.restore();
      break;
    }
    case 'zoom':
      draw(before, -w * t * 0.12, -h * t * 0.12, w * (1 + t * 0.24), h * (1 + t * 0.24));
      ctx.globalAlpha = t;
      draw(after, -w * (1 - t) * 0.24, -h * (1 - t) * 0.24, w * (1 + (1 - t) * 0.48), h * (1 + (1 - t) * 0.48));
      ctx.globalAlpha = 1;
      break;
    case 'cube': {
      ctx.fillStyle = '#161a19';
      ctx.fillRect(0, 0, w, h);
      const angle = t * Math.PI / 2;
      const join = w * Math.cos(angle) / (Math.cos(angle) + Math.sin(angle));
      const inset = h * 0.11 * Math.sin(angle * 2);
      // Project the two faces as vertical strips with a shared moving edge.
      for (const [image, left, right, entering] of [[before, 0, join, false], [after, join, w, true]]) {
        const strips = 36;
        for (let i = 0; i < strips; i++) {
          const x = Math.round(left + (right - left) * i / strips);
          const next = Math.round(left + (right - left) * (i + 1) / strips);
          if (next <= x) continue;
          const taper = inset * (entering ? i / strips : 1 - i / strips);
          ctx.drawImage(image, image.width * i / strips, 0, image.width / strips, image.height,
            x, taper, next - x, h - taper * 2);
        }
      }
      break;
    }
    case 'mosaic': {
      draw(before);
      const columns = 8;
      const rows = 6;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          const delay = ((x * 17 + y * 31) % 47) / 47 * 0.72;
          const size = ease(clamp((progress - delay) / 0.28));
          const bw = w / columns;
          const bh = h / rows;
          cut(after, (x + (1 - size) / 2) * bw, (y + (1 - size) / 2) * bh, bw * size, bh * size);
        }
      }
      break;
    }
    case 'blinds':
      draw(before);
      for (let i = 0; i < 10; i++) cut(after, 0, i * h / 10, w, t * h / 10);
      break;
    default:
      draw(before);
      ctx.globalAlpha = t;
      draw(after);
      ctx.globalAlpha = 1;
  }
}
