import { get, put, allWorks, remove, startSession, cancelSession, finishSession, updateWork } from './storage.js?v=20261206-time';
import {
  effects, timing, timeDisplays, defaultTimeDisplay, workTimeDisplay, movieTimeLabels,
  prepareMovie, movieDuration, renderMovieAt, loadTimeFont,
} from './movie.js?v=20261206-type';
import { canExportMovie, exportMovie } from './export.js?v=20261206-type';
import { decodeImage, loadImage, snapshotPhoto, drawRotatedPhoto, encodePhoto, landscapeAspect, portraitAspect } from './photo.js';

const app = document.querySelector('#app');
const defaults = { ghost: true, opacity: 35, mode: 'random', manual: 'fade', lastRandom: null, timeDisplay: defaultTimeDisplay };
const dateLabel = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'full' });
const timeLabel = new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateOf = value => {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-');
};
const labelDay = key => dateLabel.format(new Date(key + 'T00:00:00'));
const timeRange = work => {
  const ending = dateOf(work.endAt) === work.day ? '' : labelDay(dateOf(work.endAt)) + ' ';
  return timeLabel.format(work.startAt) + ' 〜 ' + ending + timeLabel.format(work.endAt);
};
const pick = (...excluded) => {
  const options = Object.keys(effects).filter(id => !excluded.includes(id));
  return options[Math.floor(Math.random() * options.length)];
};
// Session IDs are opaque. getRandomValues also works on Safari versions without randomUUID.
const newSessionId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const button = (label, action, style = '') => '<button type="button" data-action="' + action + '" class="' + style + '">' + label + '</button>';
const query = selector => app.querySelector(selector);
const action = (name, run) => query('[data-action="' + name + '"]').addEventListener('click', run);
let settings = { ...defaults };
let stream;
let cameraVersion = 0;
let viewVersion = 0;
let animation;
let exportController;
let urls = [];
let saveQueue = Promise.resolve();
let screen = '';
let watchCamera = null;

function stopCamera() {
  cameraVersion++;
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  const video = query('video');
  if (video) {
    video.classList.remove('is-live');
    video.srcObject = null;
  }
}

function suspendCamera() {
  if (screen !== 'camera') return;
  stopCamera();
  watchCamera?.();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    suspendCamera();
    exportController?.abort();
  }
});
window.addEventListener('pagehide', () => {
  suspendCamera();
  exportController?.abort();
  cancelAnimationFrame(animation);
});
window.addEventListener('pageshow', event => {
  if (event.persisted) watchCamera?.();
});

function show(name, body) {
  exportController?.abort();
  exportController = undefined;
  stopCamera();
  cancelAnimationFrame(animation);
  urls.forEach(url => URL.revokeObjectURL(url));
  urls = [];
  watchCamera = null;
  screen = name;
  app.dataset.screen = name;
  viewVersion++;
  app.innerHTML = body + '<p class="notice" role="status" hidden></p>';
  const heading = query('h1');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
  return viewVersion;
}

function imageUrl(blob) {
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
}

function report(error, savingPhoto = false) {
  const notice = query('.notice');
  notice.hidden = false;
  if (error?.name === 'QuotaExceededError') {
    notice.textContent = '空き容量が足りません。不要な作品を削除するか、端末の空き容量を増やしてからお試しください。';
  } else if (savingPhoto && error?.name !== 'Error') {
    const code = /^[A-Za-z]{1,40}$/.test(error?.name ?? '') ? '（' + error.name + '）' : '';
    notice.textContent = '写真を保存できませんでした' + code + '。もう一度「この写真を使う」を押してください。';
  } else {
    notice.textContent = error?.name === 'Error' ? error.message :
      'データを読み込み、または保存できませんでした。端末の保存設定を確認して、もう一度お試しください。';
  }
  if (savingPhoto) notice.scrollIntoView({ block: 'nearest' });
}

function task(run) {
  let busy = false;
  return async event => {
    if (busy) return;
    const version = viewVersion;
    const control = event?.currentTarget;
    busy = true;
    if (control) control.disabled = true;
    query('.notice').hidden = true;
    try { await run(); } catch (error) {
      if (version === viewVersion) report(error);
    } finally {
      busy = false;
      if (control) control.disabled = false;
    }
  };
}

async function home() {
  const version = show('home', '<section class="hero"><h1>AidaFrame</h1>' +
    '<p class="tagline">2枚の写真、その間にある時間。</p><p class="today">' +
    labelDay(dateOf(Date.now())) + '</p></section><div id="home-controls">読み込み中…</div><footer>写真と作品はこのブラウザに保存されます。ブラウザのデータを消去すると失われることがあります。</footer>');
  try {
    await saveQueue.catch(() => {});
    const [session, persisted] = await Promise.all([get('state', 'session'), get('state', 'settings')]);
    if (version !== viewVersion) return;
    settings = { ...defaults, ...persisted };
    query('#home-controls').innerHTML = (session ?
      '<figure><img src="' + imageUrl(session.startPhoto) + '" alt="はじまりの写真"><figcaption>記録中 · ' +
        timeLabel.format(session.startAt) + ' 開始</figcaption></figure>' :
      '<div class="empty-frame" aria-hidden="true"><span></span><span></span></div>') +
      '<div class="stack">' + button(session ? '作業をおわる' : 'はじめる', 'capture', 'primary') +
      button('コレクション', 'collection') + (session ? button('記録を取り消す', 'cancel', 'quiet') : '') + '</div>';
    action('capture', () => camera(session));
    action('collection', task(() => collection()));
    if (session) action('cancel', task(async () => {
      if (confirm('進行中の記録を取り消しますか？ はじまりの写真も削除されます。')) {
        await cancelSession(session);
        await home();
      }
    }));
  } catch (error) {
    if (version !== viewVersion) return;
    query('#home-controls').innerHTML = button('もう一度読み込む', 'retry', 'primary');
    action('retry', home);
    report(error);
  }
}

function saveGhost(patch) {
  settings = { ...settings, ...patch };
  const snapshot = settings;
  const version = viewVersion;
  saveQueue = saveQueue.catch(() => {}).then(() => put('state', snapshot, 'settings'));
  saveQueue.catch(error => { if (viewVersion === version) report(error); });
}

function camera(session) {
  const turns = session?.startPhotoTurns;
  const guide = Number.isInteger(turns) ? session.startPhoto : undefined;
  const aspect = session?.photoAspect ?? (matchMedia('(orientation: portrait)').matches ? portraitAspect : landscapeAspect);
  const title = session ? 'おわりの写真を撮る' : 'はじまりの写真を撮る';
  const version = show('camera', '<header class="row">' + button('戻る', 'back', 'quiet') +
    '<h1>' + title + '</h1></header><div class="capture-stage"><div class="viewport capture-frame">' +
    '<video autoplay muted playsinline></video></div></div><div class="capture-controls">' +
    '<p class="camera-status" role="status">カメラを準備しています…</p>' +
    (guide instanceof Blob && guide.size > 0 ? '<div class="ghost-controls" hidden><label><input type="checkbox" id="ghost"> ゴースト表示</label>' +
      '<label id="opacity-row" for="opacity">不透明度 <output id="opacity-value"></output><input id="opacity" type="range" min="10" max="80"></label></div>' : '') +
    '<div class="capture-actions"><button type="button" class="shutter" data-action="shutter" aria-label="撮影" disabled></button>' +
    button('カメラを再開', 'restart') +
    '<label id="file-choice" class="file-choice" hidden>写真を選ぶ<input type="file" accept="image/*" aria-describedby="file-help"></label>' +
    '<p id="file-help" class="muted" hidden>写真ファイルを選ぶ場合は、ゴースト撮影アシストを利用できません。</p></div></div>');
  const viewport = query('.viewport');
  viewport.style.setProperty('--photo-aspect', aspect);
  const guideControls = query('.ghost-controls');
  let ghost;
  let cameraReady = false;
  const video = query('video');
  const status = query('.camera-status');
  const shutter = query('[data-action="shutter"]');
  const restart = query('[data-action="restart"]');
  const file = query('input[type=file]');
  function present(state, message = '') {
    if (version !== viewVersion) return;
    status.textContent = message;
    status.hidden = !message;
    cameraReady = state === 'ready';
    video.classList.toggle('is-live', cameraReady);
    shutter.hidden = state === 'paused' || state === 'failed';
    shutter.disabled = !cameraReady;
    restart.hidden = state !== 'paused' && state !== 'failed';
    query('#file-choice').hidden = state !== 'failed';
    query('#file-help').hidden = state !== 'failed';
    if (guideControls) syncGuide();
  }
  function syncGuide() {
    guideControls.hidden = !ghost || !cameraReady;
    if (!ghost) return;
    ghost.hidden = !settings.ghost || !cameraReady;
    ghost.style.opacity = settings.opacity / 100;
    query('#ghost').checked = settings.ghost;
    query('#opacity-row').hidden = !settings.ghost;
    query('#opacity').value = settings.opacity;
    query('#opacity-value').value = settings.opacity + '%';
  }
  async function open() {
    stopCamera();
    const attempt = cameraVersion;
    present('loading', 'カメラを準備しています…');
    try {
      const candidate = await navigator.mediaDevices.getUserMedia({ audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } } });
      if (attempt !== cameraVersion || version !== viewVersion || document.hidden) {
        candidate.getTracks().forEach(track => track.stop());
        return;
      }
      stream = candidate;
      video.srcObject = candidate;
      await video.play();
      if (attempt === cameraVersion) showLiveFrame();
    } catch (error) {
      if (attempt !== cameraVersion || version !== viewVersion) return;
      stopCamera();
      present('failed', error?.name === 'NotAllowedError' ?
        'カメラの使用が許可されていません。写真を選ぶか、ブラウザの権限を確認してください。' :
        'カメラを利用できません。写真を選ぶか、カメラを再開してください。');
    }
  }
  function showLiveFrame() {
    if (version === viewVersion && stream && video.srcObject === stream &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
      viewport.style.setProperty('--photo-aspect', video.videoWidth / video.videoHeight);
      present('ready');
    }
  }
  video.addEventListener('resize', showLiveFrame);
  video.addEventListener('loadeddata', showLiveFrame);
  video.addEventListener('playing', showLiveFrame);
  watchCamera = () => present('paused', 'カメラを停止しました。撮影するには再開してください。');
  action('back', home);
  action('restart', open);
  if (guideControls) {
    // Keep the URL alive while this screen owns the image, including during decoding.
    decodeImage(imageUrl(guide)).then(image => {
      if (version !== viewVersion) return;
      ghost = document.createElement('canvas');
      // Undo the review edit for alignment while keeping the saved photo as confirmed.
      drawRotatedPhoto(image, ghost, (4 - turns) % 4);
      ghost.className = 'ghost';
      ghost.setAttribute('aria-hidden', 'true');
      syncGuide();
      viewport.append(ghost);
    }).catch(() => {
      // An unreadable guide still allows ordinary camera capture.
      guideControls.remove();
    });
    query('#ghost').addEventListener('change', event => {
      saveGhost({ ghost: event.target.checked });
      syncGuide();
    });
    query('#opacity').addEventListener('input', event => {
      saveGhost({ opacity: Number(event.target.value) });
      syncGuide();
    });
  }
  const review = (source, capturedAt) => {
    if (version !== viewVersion) return;
    const still = snapshotPhoto(source);
    if (source === video) suspendCamera();
    confirmPhoto(session, still, capturedAt);
  };
  action('shutter', task(() => review(video, Date.now())));
  file.addEventListener('change', task(async () => {
    const selected = file.files[0];
    file.value = '';
    if (selected) await review(await loadImage(selected), Date.now());
  }));
  open();
}

function confirmPhoto(session, still, capturedAt) {
  const version = show('review', '<header class="row">' + button('戻る', 'back', 'quiet') +
    '<h1>写真を確認</h1><div class="rotation-controls">' +
    '<button type="button" class="quiet" data-action="rotate-left" aria-label="左に90度回転">↶</button>' +
    '<button type="button" class="quiet" data-action="rotate-right" aria-label="右に90度回転">↷</button></div></header>' +
    '<div class="capture-stage"><figure class="capture-frame"><canvas role="img" aria-label="撮影した写真"></canvas></figure></div>' +
    '<div class="capture-controls"><p class="orientation-message" role="status" hidden>' +
    'はじまりの写真と向きが異なります。写真を回転するか、撮り直してください。</p>' +
    '<div class="capture-actions">' + button('撮り直す', 'retake') +
    button('この写真を使う', 'save', 'primary') + '</div></div>');
  const preview = query('.capture-frame');
  const canvas = query('canvas');
  const message = query('.orientation-message');
  const back = query('[data-action="back"]');
  const retake = query('[data-action="retake"]');
  const save = query('[data-action="save"]');
  const rotateLeft = query('[data-action="rotate-left"]');
  const rotateRight = query('[data-action="rotate-right"]');
  const startAspect = session?.photoAspect ?? landscapeAspect;
  let turns = 0;

  function updatePreview(delta) {
    turns = (turns + delta + 4) % 4;
    drawRotatedPhoto(still, canvas, turns);
    const aspect = canvas.width / canvas.height;
    preview.style.setProperty('--photo-aspect', aspect);
    const mismatched = Boolean(session) && (startAspect < 1) !== (aspect < 1);
    message.hidden = !mismatched;
    save.disabled = mismatched;
  }

  updatePreview(0);
  action('rotate-left', () => updatePreview(-1));
  action('rotate-right', () => updatePreview(1));
  action('back', home);
  action('retake', () => camera(session));
  action('save', task(async () => {
    back.disabled = retake.disabled = rotateLeft.disabled = rotateRight.disabled = true;
    try {
      await saveQueue.catch(() => {});
      const aspect = canvas.width / canvas.height;
      const blob = await encodePhoto(canvas);
      if (!session) {
        await startSession({
          id: newSessionId(), startAt: capturedAt, startPhoto: blob, photoAspect: aspect, startPhotoTurns: turns,
        });
        if (version === viewVersion) await home();
        return;
      }
      const effect = settings.mode === 'random' ? pick(settings.lastRandom) : settings.manual;
      const next = settings.mode === 'random' ? { ...settings, lastRandom: effect } : settings;
      const work = {
        ...session, day: dateOf(session.startAt), endAt: capturedAt,
        durationMs: Math.max(0, capturedAt - session.startAt), endPhoto: blob, effect, timing,
        timeDisplay: settings.timeDisplay,
      };
      await finishSession(work, next);
      settings = next;
      if (version === viewVersion) await movie(work, { autoplay: true });
    } catch (error) {
      if (version === viewVersion) report(error, true);
    } finally {
      back.disabled = retake.disabled = rotateLeft.disabled = rotateRight.disabled = false;
    }
  }));
}

function setupMovieExport(photos, currentWork, controls, version) {
  const available = canExportMovie();
  const result = query('.export-result');
  const status = query('.export-status');
  const help = query('.export-help');
  const progress = query('progress');
  const links = query('.export-links');
  const download = query('.download');
  const share = query('[data-action="share"]');
  let url;
  let file;

  function clear() {
    if (url) {
      URL.revokeObjectURL(url);
      urls = urls.filter(entry => entry !== url);
      download.removeAttribute('href');
      url = undefined;
    }
    file = undefined;
    links.hidden = true;
    progress.hidden = true;
    result.hidden = available;
    status.textContent = available ? '' : 'このブラウザは動画の書き出しに対応していません。';
    help.textContent = '';
  }

  clear();
  action('share', task(async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error.name !== 'AbortError') help.textContent = '共有できない場合は、ダウンロードでファイルに保存してください。';
    }
  }));
  action('export', task(async () => {
    if (!available || exportController) return;
    const controller = new AbortController();
    exportController = controller;
    clear();
    controls.forEach(control => { control.disabled = true; });
    cancelAnimationFrame(animation);
    result.hidden = progress.hidden = false;
    status.textContent = '動画を生成中… この画面を開いたままお待ちください。';
    progress.value = 0;
    const work = currentWork();

    try {
      const { blob, label, extension } = await exportMovie(photos, work, {
        signal: controller.signal,
        onProgress: percent => { progress.value = percent; },
      });
      if (viewVersion !== version || controller.signal.aborted) return;
      const started = new Date(work.startAt);
      const stamp = [started.getHours(), started.getMinutes(), started.getSeconds()]
        .map(value => String(value).padStart(2, '0')).join('');
      const name = 'AidaFrame_' + work.day + '_' + stamp + '_' + work.id.slice(0, 8) + '.' + extension;
      url = imageUrl(blob);
      download.href = url;
      download.download = name;
      file = new File([blob], name, { type: blob.type });
      let canShare = false;
      try {
        canShare = Boolean(navigator.share && navigator.canShare?.({ files: [file] }));
      } catch { /* Download remains available. */ }
      share.hidden = !canShare;
      links.hidden = false;
      status.textContent = label + ' の動画を生成しました。';
      help.textContent = canShare && extension === 'mp4'
        ? '写真アプリに入れるには「共有・保存」を押し、「ビデオを保存」が表示された場合に選んでください。'
        : 'ダウンロードした動画は端末の「ファイル」などで開けます。';
    } catch (error) {
      if (version !== viewVersion) return;
      status.textContent = controller.signal.aborted
        ? '動画の生成を中断しました。もう一度「動画を保存」を押してください。'
        : error.message;
    } finally {
      if (exportController === controller) exportController = undefined;
      progress.hidden = true;
      controls.forEach(control => { control.disabled = false; });
    }
  }));
  return { available, clear };
}

async function movie(initial, { autoplay = false, returnTo } = {}) {
  let work = initial;
  const options = Object.entries(effects).map(([id, name]) => '<option value="' + id + '">' + name + '</option>').join('');
  const timeOptions = Object.entries(timeDisplays).map(([id, name]) => '<option value="' + id + '">' + name + '</option>').join('');
  const version = show('movie', '<header class="row">' + button('ホーム', 'home', 'quiet') +
    '<h1>ムービー</h1></header><p class="metadata">' + labelDay(work.day) + '<br>' + timeRange(work) +
    '</p><canvas width="800" height="600" aria-label="はじまりとおわりの写真のムービー"></canvas>' +
    '<div class="stack">' + button('再生', 'play', 'primary') +
    '<label class="field">アニメーション<select id="effect">' + options + '</select></label>' +
    '<label class="field">時間表示<select id="time-display">' + timeOptions + '</select></label>' +
    button('ランダム再抽選', 'reroll') + button('動画を保存', 'export') +
    '<section class="export-result" hidden aria-label="動画ファイル">' +
    '<p class="export-status" role="status"></p><progress max="100" value="0" aria-label="動画の生成進捗" hidden></progress>' +
    '<div class="export-links" hidden><a class="download" download>ダウンロード</a>' +
    button('共有・保存', 'share') + '</div><p class="export-help muted"></p></section>' +
    (returnTo ? button('コレクションに戻る', 'collection') : '') + '</div>');
  action('home', home);
  if (returnTo) action('collection', task(returnTo));
  const select = query('#effect');
  const timeSelect = query('#time-display');
  const play = query('[data-action="play"]');
  const reroll = query('[data-action="reroll"]');
  const canvas = query('canvas');
  const exportButton = query('[data-action="export"]');
  select.value = work.effect;
  timeSelect.value = workTimeDisplay(work);
  play.disabled = reroll.disabled = select.disabled = timeSelect.disabled = exportButton.disabled = true;
  try {
    const [startPhoto, endPhoto] = await Promise.all([loadImage(work.startPhoto), loadImage(work.endPhoto), loadTimeFont()]);
    const photos = [startPhoto, endPhoto];
    if (version !== viewVersion) return;
    const [before, after] = prepareMovie(canvas, ...photos);
    let labels = movieTimeLabels(work);
    let renderedAt = 0;
    const render = elapsed => {
      renderedAt = elapsed;
      renderMovieAt(canvas, before, after, work.effect, work.timing, elapsed, labels);
    };
    render(0);
    const playback = () => {
      cancelAnimationFrame(animation);
      render(0);
      play.textContent = 'もう一度再生';
      const { start, transition } = work.timing;
      const duration = movieDuration(work.timing);
      const since = performance.now();
      let finished = false;
      const tick = now => {
        const elapsed = now - since;
        if (elapsed >= start && elapsed < start + transition) {
          render(elapsed);
        } else if (elapsed >= start + transition && !finished) {
          render(elapsed);
          finished = true;
        }
        if (elapsed < duration) animation = requestAnimationFrame(tick);
      };
      animation = requestAnimationFrame(tick);
    };
    const exporter = setupMovieExport(photos, () => work, [play, reroll, select, timeSelect], version);
    const change = async (changes, preferences) => {
      select.disabled = timeSelect.disabled = reroll.disabled = exportButton.disabled = true;
      try {
        await updateWork(work.id, changes, preferences);
        settings = { ...settings, ...preferences };
        if (version !== viewVersion) return;
        work = { ...work, ...changes };
        labels = movieTimeLabels(work);
        exporter.clear();
        if (changes.effect) playback();
        else render(renderedAt);
      } finally {
        select.value = work.effect;
        timeSelect.value = workTimeDisplay(work);
        select.disabled = timeSelect.disabled = reroll.disabled = false;
        exportButton.disabled = !exporter.available;
      }
    };
    action('play', playback);
    action('reroll', task(() => {
      const effect = pick(work.effect, settings.lastRandom);
      return change({ effect }, { mode: 'random', lastRandom: effect });
    }));
    select.addEventListener('change', task(() => change({ effect: select.value }, { mode: 'manual', manual: select.value })));
    timeSelect.addEventListener('change', task(() => change({ timeDisplay: timeSelect.value }, { timeDisplay: timeSelect.value })));
    play.disabled = reroll.disabled = select.disabled = timeSelect.disabled = false;
    exportButton.disabled = !exporter.available;
    if (autoplay) playback();
  } catch (error) {
    if (version === viewVersion) report(error);
  }
}

async function collection(month = new Date(), selected = dateOf(Date.now())) {
  const opened = viewVersion;
  const works = await allWorks();
  if (opened !== viewVersion) return;
  const year = month.getFullYear();
  const number = month.getMonth();
  const first = new Date(year, number, 1);
  const last = new Date(year, number + 1, 0).getDate();
  const daysWithWorks = new Set(works.map(work => work.day));
  const dates = Array.from({ length: last }, (_, index) => {
    const day = index + 1;
    const key = dateOf(new Date(year, number, day));
    const mark = daysWithWorks.has(key);
    return '<button type="button" data-day="' + key + '" aria-label="' + day + '日' + (mark ? '、作品あり' : '') +
      '" aria-pressed="' + (key === selected) + '"' + (mark ? ' class="marked"' : '') + '>' + day + '</button>';
  });
  show('collection', '<header class="row">' + button('ホーム', 'home', 'quiet') + '<h1>コレクション</h1></header>' +
    '<section aria-label="カレンダー"><div class="month">' + button('前月', 'prev') + '<h2>' + year + '年' +
    (number + 1) + '月</h2>' + button('翌月', 'next') + '</div><div class="calendar">' +
    Array.from('日月火水木金土', day => '<span class="weekday">' + day + '</span>').join('') +
    '<span aria-hidden="true"></span>'.repeat(first.getDay()) + dates.join('') +
    '</div></section><section id="works"></section>');
  action('home', home);
  const move = offset => {
    const next = new Date(year, number + offset, 1);
    const today = dateOf(Date.now());
    return collection(next, today.slice(0, 7) === dateOf(next).slice(0, 7) ? today : dateOf(next));
  };
  action('prev', task(() => move(-1)));
  action('next', task(() => move(1)));
  let thumbs = [];
  function showDay(key) {
    for (const url of thumbs) URL.revokeObjectURL(url);
    urls = urls.filter(url => !thumbs.includes(url));
    thumbs = [];
    app.querySelectorAll('[data-day]').forEach(control => control.setAttribute('aria-pressed', control.dataset.day === key));
    const items = works.filter(work => work.day === key).sort((a, b) => a.startAt - b.startAt);
    const rows = items.map((work, index) => {
      const url = imageUrl(work.endPhoto);
      thumbs.push(url);
      return '<article class="work"><img src="' + url + '" alt="おわりの写真" loading="lazy"><div><p>' +
        timeRange(work) + '</p><p class="muted">' + effects[work.effect] + '</p><div class="actions">' +
        button('再生', 'work-' + index) + button('削除', 'delete-' + index, 'quiet') + '</div></div></article>';
    });
    query('#works').innerHTML = '<h2>' + labelDay(key) + '</h2>' +
      (rows.length ? rows.join('') : '<p class="muted">この日の作品はありません。</p>');
    items.forEach((work, index) => {
      const returnTo = () => collection(month, key);
      action('work-' + index, () => movie(work, { returnTo, autoplay: true }));
      action('delete-' + index, task(async () => {
        if (!confirm('この作品と2枚の写真を削除しますか？')) return;
        await remove('works', work.id);
        await returnTo();
      }));
    });
  }
  app.querySelectorAll('[data-day]').forEach(control => control.addEventListener('click', () => showDay(control.dataset.day)));
  showDay(selected);
}

home();
