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
const clamp = value => Math.min(1, Math.max(0, value));
const ease = value => value * value * (3 - 2 * value);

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

export function renderMovieAt(canvas, before, after, effect, { start, transition }, elapsed) {
  frame(canvas, before, after, effect, (elapsed - start) / transition);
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
