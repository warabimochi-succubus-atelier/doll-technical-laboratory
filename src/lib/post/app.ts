// 投稿アプリの画面の動き（src/pages/post/index.astro から呼ぶ）
import {
  base64ToBytes,
  BRANCH,
  checkAccess,
  commitFiles,
  fileExists,
  getFileBase64,
  getTextFile,
  GitHubError,
  listDir,
  type NewFile,
} from './github';
import { blobToBase64, resizeToJpeg, textToBase64 } from './image';
import { buildLogMarkdown, nowInJapan, parseLogMarkdown, splitLines, type LogInput } from './markdown';
import { parseReview, REVIEW_PROMPT, REVIEW_URL } from './review-prompt';
import { clearSettings, loadSettings, saveSettings, type Settings } from './storage';
import type { Experiment } from '../../data/experiments';

export const DEFAULT_REPO = 'warabimochi-succubus-atelier/doll-technical-laboratory';
const MAX_PHOTOS = 5;
const MAX_CAPTION = 20; // 写真の見出しの最大文字数
const LOGS_DIR = 'src/content/logs';
const PHOTOS_DIR = 'public/images/logs';
const PAST_PAGE = 10;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** エラーを利用者向けの1行にする */
export function describeError(e: unknown): string {
  if (e instanceof GitHubError) {
    if (e.status === 401) return 'トークンの有効期限が切れているか、正しくありません。設定から入れ直してください。';
    if (e.status === 403) return 'トークンの権限が足りません（Contents の書き込みが必要です）。設定から入れ直してください。';
    if (e.status === 404) return 'ファイルかリポジトリが見つかりません。すでに削除されたか、設定が違う可能性があります。';
    if (e.status === 409 || e.status === 422) return 'GitHub 側の更新とぶつかりました。もう一度お試しください。';
    return `GitHub でエラーが起きました（${e.status}${e.message ? `: ${e.message}` : ''}）。`;
  }
  if (e instanceof TypeError) return '通信できませんでした。電波のよい場所でもう一度お試しください。';
  return e instanceof Error ? e.message : '原因の分からないエラーが起きました。';
}

/** 写真：新しく選んだもの（blob）と、編集中のログにもともと付いていたもの（name）。caption は短い見出し（空欄可） */
type Photo = { preview: string; caption: string } & ({ blob: Blob; name?: undefined } | { name: string; blob?: undefined });

/** 編集中のログ */
interface Editing {
  stem: string; // ファイル名（拡張子なし）
  originalPhotos: string[];
}

export function initPostApp() {
  const siteUrl = document.body.dataset.siteUrl ?? '/';
  const form = $<HTMLFormElement>('post-form');
  const photoInput = $<HTMLInputElement>('photo-input');
  const photoList = $<HTMLUListElement>('photo-list');
  const bgRow = $('check-background-row');
  const bgCheck = $<HTMLInputElement>('check-background');
  const publicCheck = $<HTMLInputElement>('check-public');
  const title = $<HTMLInputElement>('title');
  const date = $<HTMLInputElement>('date');
  const fields = {
    used: $<HTMLTextAreaElement>('used'),
    doya: $<HTMLTextAreaElement>('doya'),
    gunu: $<HTMLTextAreaElement>('gunu'),
    score: $<HTMLInputElement>('score'),
    review: $<HTMLTextAreaElement>('review'),
    suggestions: $<HTMLTextAreaElement>('suggestions'),
    memo: $<HTMLTextAreaElement>('memo'),
  };
  const formError = $('form-error');
  const status = $('status');
  const submit = $<HTMLButtonElement>('submit');
  const deleteBtn = $<HTMLButtonElement>('delete-log');
  const banner = $('settings-banner');
  const editingBanner = $('editing-banner');
  const editingLabel = $('editing-label');

  const tabNew = $<HTMLButtonElement>('tab-new');
  const tabPast = $<HTMLButtonElement>('tab-past');
  const pastView = $('past-view');
  const pastList = $<HTMLUListElement>('past-list');
  const pastMore = $<HTMLButtonElement>('past-more');
  const pastError = $('past-error');

  const dialog = $<HTMLDialogElement>('settings');
  const repoInput = $<HTMLInputElement>('repo');
  const tokenInput = $<HTMLInputElement>('token');
  const settingsError = $('settings-error');

  let settings: Settings | undefined;
  let photos: Photo[] = [];
  let coverPhoto: Photo | null = null; // 代表写真に選んだ写真（選んでいない・外したときは1枚目）
  let editing: Editing | null = null;
  let busy = false;
  let processing = 0; // 縮小中の写真の数
  let formGeneration = 0; // 入力欄をリセットするたびに増える（リセット前に始めた縮小の結果を捨てるため）
  let pastNames: string[] = [];
  let pastShown = 0;

  const showError = (el: HTMLElement, message: string) => {
    el.textContent = message;
    el.hidden = !message;
  };
  const setBusy = (b: boolean) => {
    busy = b;
    submit.disabled = b || processing > 0;
    deleteBtn.disabled = b;
  };
  /** 投稿・更新・削除のあとは一覧を読み直させる */
  const invalidatePast = () => {
    pastNames = [];
    pastShown = 0;
    pastList.replaceChildren();
    pastMore.hidden = true;
  };
  const needSettings = () => {
    if (settings) return settings;
    throw new Error('GitHub の設定がまだです。右上の ⚙ から設定してください。');
  };

  // ---- 写真 ----
  const renderPhotos = () => {
    if (coverPhoto && !photos.includes(coverPhoto)) coverPhoto = null;
    const cover = coverPhoto ?? photos[0];
    photoList.replaceChildren(
      ...photos.map((p, i) => {
        const li = document.createElement('li');
        const img = document.createElement('img');
        img.src = p.preview;
        img.alt = `写真${i + 1}`;
        // 短い見出し（「下塗り」「乾燥後」など。空欄可）
        const caption = Object.assign(document.createElement('input'), {
          type: 'text',
          value: p.caption,
          maxLength: MAX_CAPTION,
          placeholder: '見出し（任意）',
          className: 'post-photo-caption',
          enterKeyHint: 'done',
        });
        caption.setAttribute('aria-label', `写真${i + 1}の見出し`);
        caption.addEventListener('input', () => (p.caption = caption.value));
        // 見出し欄で改行キーを押しても投稿されないようにする（キーボードを閉じるだけ）
        caption.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            caption.blur();
          }
        });
        const del = Object.assign(document.createElement('button'), { type: 'button', className: 'post-photo-del', textContent: '×' });
        del.setAttribute('aria-label', `写真${i + 1}を外す`);
        del.addEventListener('click', () => {
          URL.revokeObjectURL(p.preview);
          photos.splice(i, 1);
          renderPhotos();
        });
        // 並べ替え：左右の写真と入れ替える（先頭の ‹ と末尾の › は出さない）
        const move = (step: -1 | 1, text: string, label: string) => {
          const b = Object.assign(document.createElement('button'), { type: 'button', className: `post-photo-move post-photo-move-${step < 0 ? 'prev' : 'next'}`, textContent: text });
          b.setAttribute('aria-label', `写真${i + 1}を${label}`);
          b.addEventListener('click', () => {
            const j = i + step;
            [photos[i], photos[j]] = [photos[j], photos[i]];
            renderPhotos();
            // 続けて動かせるよう、移った先の同じボタン（なければ反対側）にフォーカスを戻す
            const moved = photoList.children[j];
            moved?.querySelector<HTMLButtonElement>(`.post-photo-move-${step < 0 ? 'prev' : 'next'}`)?.focus() ??
              moved?.querySelector<HTMLButtonElement>('.post-photo-move')?.focus();
          });
          return b;
        };
        // 代表写真（トップページと制作ログ一覧のサムネイル）。★が今の代表、☆を押すとその写真が代表になる
        const isCover = p === cover;
        const star = Object.assign(document.createElement('button'), {
          type: 'button',
          className: `post-photo-cover${isCover ? ' is-cover' : ''}`,
          textContent: isCover ? '★ 代表' : '☆',
        });
        star.setAttribute('aria-pressed', String(isCover));
        star.setAttribute('aria-label', `写真${i + 1}を代表写真にする`);
        star.addEventListener('click', () => {
          coverPhoto = p;
          renderPhotos();
          photoList.children[i]?.querySelector<HTMLButtonElement>('.post-photo-cover')?.focus();
        });
        const box = Object.assign(document.createElement('div'), { className: 'post-photo-thumb' });
        box.append(img, star, del);
        if (i > 0) box.append(move(-1, '‹', '前へ移す'));
        if (i < photos.length - 1) box.append(move(1, '›', '後ろへ移す'));
        li.append(box, caption);
        return li;
      }),
    );
    // 背景の確認は「新しく追加した写真」があるときだけ求める
    bgRow.hidden = !photos.some((p) => p.blob);
  };

  photoInput.addEventListener('change', async () => {
    const files = [...(photoInput.files ?? [])];
    photoInput.value = '';
    showError(formError, '');
    const room = Math.max(MAX_PHOTOS - photos.length - processing, 0);
    if (files.length > room) showError(formError, `写真は${MAX_PHOTOS}枚までです。最初の${room}枚だけ追加しました。`);
    const picked = files.slice(0, room);
    const generation = formGeneration;
    processing += picked.length;
    submit.disabled = true; // 縮小が終わるまで送信させない
    for (const [i, file] of picked.entries()) {
      status.textContent = `写真を縮小しています… ${i + 1} / ${picked.length}`;
      try {
        const blob = await resizeToJpeg(file);
        if (generation === formGeneration) {
          photos.push({ blob, caption: '', preview: URL.createObjectURL(blob) });
          renderPhotos();
        }
      } catch (e) {
        if (generation === formGeneration) showError(formError, `${file.name} を読み込めませんでした。${describeError(e)}`);
      } finally {
        processing--;
      }
    }
    if (processing === 0) {
      status.textContent = '';
      submit.disabled = busy;
    }
  });

  // ---- 入力欄 ----
  const clearPhotos = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.preview));
    photos = [];
    coverPhoto = null;
    renderPhotos();
  };

  const setEditing = (e: Editing | null) => {
    editing = e;
    editingBanner.hidden = !e;
    editingLabel.textContent = e ? `${e.stem} を編集中` : '';
    submit.textContent = e ? '更新' : '投稿';
    deleteBtn.hidden = !e;
  };

  const resetForm = () => {
    formGeneration++;
    clearPhotos();
    form.reset();
    date.value = nowInJapan().date;
    setEditing(null);
    showError(formError, '');
  };

  // ---- 実験技術（メイク・アイ・造形） ----
  const experimentBoxes = () => [...form.querySelectorAll<HTMLInputElement>('input[name="experiment"]')];
  const checkedExperiments = () =>
    experimentBoxes()
      .filter((c) => c.checked)
      .map((c) => c.value as Experiment);

  // ---- 前回の材料を入れる（ビルド時に埋め込んだ、実験技術ごとの最新ログの使用材料） ----
  const lastUsed: Partial<Record<Experiment, { title: string; date: string; used: string[] }>> = JSON.parse(
    document.body.dataset.lastUsed ?? '{}',
  );
  const fillUsedBtn = $<HTMLButtonElement>('fill-used');
  const fillUsedNote = $('fill-used-note');
  const FILL_HINT = fillUsedNote.textContent ?? '';
  const updateFillUsed = () => {
    const picked = checkedExperiments();
    const sources = picked.filter((e) => lastUsed[e]);
    fillUsedBtn.disabled = sources.length === 0;
    fillUsedNote.textContent = !picked.length
      ? FILL_HINT
      : sources.length
        ? `前回：${sources.map((e) => `${e}は${lastUsed[e]!.date}「${lastUsed[e]!.title}」`).join('、')}`
        : `${picked.join('・')}の前回のログに使用材料がありません。`;
  };
  form.addEventListener('change', (e) => {
    if ((e.target as HTMLInputElement).name === 'experiment') updateFillUsed();
  });
  // reset イベントは値が戻る前に来るので、戻ったあとで表示を合わせる
  form.addEventListener('reset', () => setTimeout(updateFillUsed));
  // すでに書いてある材料は残し、まだない材料だけを下に足す
  fillUsedBtn.addEventListener('click', () => {
    const current = splitLines(fields.used.value);
    const have = new Set(current);
    const add = checkedExperiments()
      .flatMap((e) => lastUsed[e]?.used ?? [])
      .filter((u) => !have.has(u) && have.add(u));
    if (add.length) fields.used.value = [...current, ...add].join('\n');
    fillUsedNote.textContent = add.length ? `材料を${add.length}件入れました。` : '前回の材料はすべて入っています。';
  });

  // ---- AIで評価（プロンプトをコピーして、Claude を開くリンクを出す） ----
  // コピーのあとに自動で開くと iPhone ではポップアップ扱いで止まることがあるので、開くのは利用者のタップに任せる
  const copyReviewNote = $('copy-review-note');
  $('copy-review').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(REVIEW_PROMPT);
      copyReviewNote.textContent = 'コピーしました。';
      const link = document.createElement('a');
      link.href = REVIEW_URL;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Claude を開く';
      copyReviewNote.append(link, '（写真と一緒に貼り付けて送ってください）');
    } catch {
      copyReviewNote.textContent = 'コピーできませんでした。もう一度押してください。';
    }
  });

  // ---- AIの答えを貼り付けて、どやぁ・ぐぬぬ・総合評価・改善提案に振り分ける ----
  const reviewPaste = $<HTMLTextAreaElement>('review-paste');
  const applyReviewBtn = $<HTMLButtonElement>('apply-review');
  const applyReviewNote = $('apply-review-note');
  const APPLY_HINT = applyReviewNote.textContent ?? '';
  const updateApplyReview = () => (applyReviewBtn.disabled = !reviewPaste.value.trim());
  reviewPaste.addEventListener('input', updateApplyReview);
  form.addEventListener('reset', () =>
    setTimeout(() => {
      updateApplyReview();
      applyReviewNote.textContent = APPLY_HINT;
    }),
  );
  applyReviewBtn.addEventListener('click', () => {
    const r = parseReview(reviewPaste.value);
    const found = r.doya.length + r.gunu.length + r.suggestions.length + (r.score ? 1 : 0) + (r.review ? 1 : 0);
    if (!found) {
      applyReviewNote.textContent = '「良い点」「気になった点」「総合評価」「改善提案」の見出しが見つかりませんでした。';
      return;
    }
    // 見つかった項目の欄だけを入れ替える。すでに書いてある欄があれば、上書きしてよいか聞く
    const targets = [
      [fields.doya, r.doya.join('\n')],
      [fields.gunu, r.gunu.join('\n')],
      [fields.score, r.score],
      [fields.review, r.review],
      [fields.suggestions, r.suggestions.join('\n')],
    ].filter(([, v]) => v) as [HTMLInputElement | HTMLTextAreaElement, string][];
    if (targets.some(([el]) => el.value.trim()) && !confirm('すでに書いてある欄を、AIの答えで置き換えます。よろしいですか？')) return;
    for (const [el, v] of targets) el.value = v;
    reviewPaste.value = '';
    updateApplyReview();
    applyReviewNote.textContent = [
      r.doya.length && `どやぁ${r.doya.length}件`,
      r.gunu.length && `ぐぬぬ${r.gunu.length}件`,
      r.score && `総合評価${r.score}点`,
      r.review && 'コメント',
      r.suggestions.length && `改善提案${r.suggestions.length}件`,
    ]
      .filter(Boolean)
      .join('・') + 'を入れました。内容を確かめてから投稿してください。';
  });

  const fillForm = (log: LogInput) => {
    form.reset();
    title.value = log.title;
    date.value = log.date;
    experimentBoxes().forEach((c) => (c.checked = log.experiments.includes(c.value as Experiment)));
    updateFillUsed();
    fields.used.value = log.used.join('\n');
    fields.doya.value = log.doya.join('\n');
    fields.gunu.value = log.gunu.join('\n');
    fields.score.value = log.score;
    fields.review.value = log.review;
    fields.suggestions.value = log.suggestions.join('\n');
    fields.memo.value = log.memo;
  };

  const readForm = () => ({
    date: date.value || nowInJapan().date,
    title: title.value.trim(),
    experiments: checkedExperiments(),
    used: splitLines(fields.used.value),
    doya: splitLines(fields.doya.value),
    gunu: splitLines(fields.gunu.value),
    score: fields.score.value.trim(),
    review: fields.review.value,
    suggestions: splitLines(fields.suggestions.value),
    memo: fields.memo.value,
  });

  // ---- 画面の切り替え ----
  const showView = (view: 'new' | 'past') => {
    tabNew.setAttribute('aria-pressed', String(view === 'new'));
    tabPast.setAttribute('aria-pressed', String(view === 'past'));
    form.hidden = view !== 'new';
    pastView.hidden = view !== 'past';
    if (view === 'past') loadPast();
  };
  tabNew.addEventListener('click', () => showView('new'));
  tabPast.addEventListener('click', () => showView('past'));

  // ---- 投稿・更新 ----
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    showError(formError, '');
    const input = readForm();
    const hasNewPhotos = photos.some((p) => p.blob);

    const problem = processing > 0
      ? '写真の縮小が終わるまでお待ちください。'
      : !settings
      ? 'GitHub の設定がまだです。右上の ⚙ から設定してください。'
      : !input.title
        ? '件名を入力してください。'
        : input.score && !/^(100|[1-9]?\d)$/.test(input.score)
        ? '総合評価は 0〜100 の数字で入力してください。'
        : photos.length === 0 && !input.doya.length && !input.gunu.length && !input.used.length && !input.memo.trim() && !input.score && !input.review.trim() && !input.suggestions.length
          ? '写真・使用材料・研究成果・メモのどれかを入力してください。'
          : hasNewPhotos && !bgCheck.checked
            ? '写真の背景を確認して、チェックを入れてください。'
            : !publicCheck.checked
              ? '公開サイトに載ることの確認にチェックを入れてください。'
              : '';
    if (problem) return showError(formError, problem);

    setBusy(true);
    const { repo, token } = settings!;
    try {
      status.textContent = '送信の準備をしています…';
      let stem: string;
      if (editing) {
        stem = editing.stem;
      } else {
        // 投稿した日時（日本時間）でファイル名を決める。万一同じ名前があれば -2, -3… を付ける
        stem = `${input.date}-${nowInJapan().time}`;
        for (let n = 2; await fileExists(repo, token, `${LOGS_DIR}/${stem}.md`); n++) {
          stem = `${input.date}-${nowInJapan().time}-${n}`;
        }
      }

      // 写真の名前：残した写真はそのまま、新しい写真は使われていない番号を振る。
      // 編集で足す写真は、前に消した写真と同じ名前にならないよう「-e編集日時」を付ける
      // （同じ名前だと、Pages やブラウザに残った古い写真がしばらく表示されてしまうため）
      const now = nowInJapan();
      const prefix = editing ? `${stem}-e${now.date.replace(/-/g, '')}${now.time}` : stem;
      const used = new Set(editing?.originalPhotos ?? []);
      let next = 1;
      const files: NewFile[] = [];
      const photoNames: string[] = [];
      for (const p of photos) {
        if (p.name) {
          photoNames.push(p.name);
          continue;
        }
        while (used.has(`${prefix}-${next}.jpg`)) next++;
        const name = `${prefix}-${next}.jpg`;
        used.add(name);
        photoNames.push(name);
        files.push({ path: `${PHOTOS_DIR}/${name}`, base64: await blobToBase64(p.blob!) });
      }
      // 編集で外した写真は削除する
      for (const old of editing?.originalPhotos ?? []) {
        if (!photoNames.includes(old)) files.push({ path: `${PHOTOS_DIR}/${old}`, delete: true });
      }
      files.push({
        path: `${LOGS_DIR}/${stem}.md`,
        base64: await textToBase64(buildLogMarkdown({ ...input, photos: photoNames, photoCaptions: photos.map((p) => p.caption.trim()), cover: coverPhoto ? photoNames[photos.indexOf(coverPhoto)] ?? '' : '' })),
      });

      status.textContent = '送信しています…';
      const verb = editing ? 'Edit' : 'Add';
      // 新規投稿は新しいファイルを足すだけなので、main が先に進んでいても自動でやり直してよい
      await commitFiles(repo, token, files, `${verb} log: ${input.date} ${input.title}`, { retryOnConflict: !editing });

      const logUrl = `${siteUrl}logs/${stem}/`;
      const done = editing ? '✅ 更新しました。' : '✅ 送信しました。';
      resetForm();
      invalidatePast();
      status.replaceChildren(
        `${done}数分でサイトに反映されます。`,
        document.createElement('br'),
        Object.assign(document.createElement('a'), { href: logUrl, textContent: logUrl, target: '_blank', rel: 'noopener' }),
      );
    } catch (err) {
      status.textContent = '';
      showError(formError, `❌ 送信できませんでした。${describeError(err)}（入力内容はそのまま残っています）`);
    } finally {
      setBusy(false);
    }
  });

  // ---- 削除 ----
  const deleteLog = async (stem: string) => {
    const { repo, token } = needSettings();
    const log = parseLogMarkdown(await getTextFile(repo, token, `${LOGS_DIR}/${stem}.md`));
    const ok = window.confirm(
      `${stem}（${log.title}）を削除します。` +
        (log.photos.length ? `写真${log.photos.length}枚も一緒に削除します。` : '') +
        '\nサイトからは消えますが、GitHub の履歴には残ります。よろしいですか？',
    );
    if (!ok) return false;
    const files: NewFile[] = [
      { path: `${LOGS_DIR}/${stem}.md`, delete: true },
      ...log.photos.map((p) => ({ path: `${PHOTOS_DIR}/${p}`, delete: true as const })),
    ];
    await commitFiles(repo, token, files, `Delete log: ${log.date} ${log.title}`);
    invalidatePast();
    return true;
  };

  deleteBtn.addEventListener('click', async () => {
    if (!editing || busy) return;
    setBusy(true);
    showError(formError, '');
    try {
      const stem = editing.stem;
      if (await deleteLog(stem)) {
        resetForm();
        status.textContent = `🗑 ${stem} を削除しました。数分でサイトから消えます。`;
      }
    } catch (err) {
      showError(formError, `❌ 削除できませんでした。${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  });

  // ---- 編集の読み込み ----
  const startEdit = async (stem: string) => {
    const { repo, token } = needSettings();
    const log = parseLogMarkdown(await getTextFile(repo, token, `${LOGS_DIR}/${stem}.md`));
    resetForm();
    fillForm(log);
    for (const [i, name] of log.photos.entries()) {
      // 投稿直後でサイトに未反映の写真もあるので、GitHub から直接読む
      const bytes = base64ToBytes(await getFileBase64(repo, token, `${PHOTOS_DIR}/${name}`));
      photos.push({ name, caption: log.photoCaptions[i] ?? '', preview: URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) });
    }
    coverPhoto = photos.find((p) => p.name === log.cover) ?? null;
    renderPhotos();
    setEditing({ stem, originalPhotos: log.photos });
    status.textContent = '';
    showView('new');
    window.scrollTo({ top: 0 });
  };

  $('cancel-edit').addEventListener('click', () => {
    resetForm();
    status.textContent = '';
  });

  // ---- 過去の投稿一覧 ----
  const renderPastItem = (name: string) => {
    const stem = name.replace(/\.md$/, '');
    const li = document.createElement('li');
    li.className = 'post-past-item';
    const main = document.createElement('div');
    main.className = 'post-past-main';
    const d = Object.assign(document.createElement('p'), { className: 'post-past-date', textContent: stem });
    const who = Object.assign(document.createElement('p'), { className: 'post-past-title', textContent: '読み込み中…' });
    const sub = Object.assign(document.createElement('p'), { className: 'post-past-sub', textContent: '' });
    main.append(d, who, sub);
    const edit = Object.assign(document.createElement('button'), { type: 'button', className: 'post-btn', textContent: '編集' });
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'post-btn', textContent: '削除' });
    const act = async (fn: () => Promise<unknown>, label: string) => {
      if (busy) return;
      setBusy(true);
      edit.disabled = del.disabled = true;
      showError(pastError, '');
      try {
        await fn();
      } catch (err) {
        showError(pastError, `❌ ${label}できませんでした。${describeError(err)}`);
      } finally {
        setBusy(false);
        edit.disabled = del.disabled = false;
      }
    };
    edit.addEventListener('click', () => act(() => startEdit(stem), '読み込め'));
    del.addEventListener('click', () =>
      act(async () => {
        if (await deleteLog(stem)) await loadPast();
      }, '削除'),
    );
    const actions = Object.assign(document.createElement('div'), { className: 'post-past-actions' });
    actions.append(edit, del);
    li.append(main, actions);

    const { repo, token } = needSettings();
    getTextFile(repo, token, `${LOGS_DIR}/${name}`)
      .then((text) => {
        const log = parseLogMarkdown(text);
        who.textContent = log.title || '（件名なし）';
        const first = log.doya[0] ?? log.gunu[0] ?? log.used[0] ?? log.memo.split('\n')[0] ?? '';
        sub.textContent = [log.photos.length ? `写真${log.photos.length}枚` : '', first].filter(Boolean).join('・');
      })
      .catch((err) => {
        who.textContent = '（読み込めませんでした）';
        sub.textContent = describeError(err);
      });
    return li;
  };

  const showMorePast = () => {
    const slice = pastNames.slice(pastShown, pastShown + PAST_PAGE);
    pastList.append(...slice.map(renderPastItem));
    pastShown += slice.length;
    pastMore.hidden = pastShown >= pastNames.length;
  };
  pastMore.addEventListener('click', showMorePast);

  const loadPast = async () => {
    if (pastNames.length) return; // 読み込み済み
    showError(pastError, '');
    invalidatePast();
    try {
      const { repo, token } = needSettings();
      pastNames = (await listDir(repo, token, LOGS_DIR)).filter((n) => n.endsWith('.md')).sort().reverse();
      if (!pastNames.length) showError(pastError, 'まだログがありません。');
      showMorePast();
    } catch (err) {
      showError(pastError, describeError(err));
    }
  };

  window.addEventListener('beforeunload', (e) => {
    if (busy) e.preventDefault();
  });

  // ---- 設定 ----
  const openSettings = () => {
    repoInput.value = settings?.repo ?? DEFAULT_REPO;
    tokenInput.value = settings?.token ?? '';
    showError(settingsError, '');
    dialog.showModal();
    // iPhone の Safari は autofocus を無視して最初の入力欄にフォーカスし、キーボードを出すことがあるので、
    // 開いた直後に見出しへフォーカスを移す（トークンは貼り付けるだけなのでキーボードは要らない）
    dialog.querySelector<HTMLElement>('.post-dialog-title')?.focus({ preventScroll: true });
  };
  $('open-settings').addEventListener('click', openSettings);
  document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', openSettings));
  $('cancel-settings').addEventListener('click', () => dialog.close());

  $<HTMLFormElement>('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const next = { repo: repoInput.value.trim(), token: tokenInput.value.trim() };
    if (!/^[\w.-]+\/[\w.-]+$/.test(next.repo)) return showError(settingsError, 'リポジトリは「持ち主/名前」の形で入力してください。');
    if (!next.token) return showError(settingsError, 'トークンを入力してください。');
    const save = $<HTMLButtonElement>('save-settings');
    save.disabled = true;
    showError(settingsError, '');
    try {
      await checkAccess(next.repo, next.token);
      await saveSettings(next);
      settings = next;
      invalidatePast();
      banner.hidden = true;
      dialog.close();
      status.textContent = `設定を保存しました（${next.repo} の ${BRANCH} に投稿します）。`;
    } catch (err) {
      showError(settingsError, describeError(err));
    } finally {
      save.disabled = false;
    }
  });

  $('delete-token').addEventListener('click', async () => {
    await clearSettings();
    settings = undefined;
    tokenInput.value = '';
    banner.hidden = false;
    showError(settingsError, 'トークンを削除しました。');
  });

  // ---- 起動 ----
  date.value = nowInJapan().date;
  renderPhotos();
  loadSettings()
    .then((s) => {
      settings = s;
      banner.hidden = !!s;
    })
    .catch(() => {
      banner.hidden = false;
    });
}
