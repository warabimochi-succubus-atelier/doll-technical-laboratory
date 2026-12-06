// 投稿内容から制作ログ（src/content/logs/*.md）を作る。
// 形式はサイトの制作ログと同じ（src/content.config.ts）。
import { experiments, type Experiment } from '../../data/experiments';

export interface LogInput {
  date: string; // YYYY-MM-DD
  title: string;
  photos: string[]; // public/images/logs/ のファイル名
  photoCaptions: string[]; // 写真ごとの短い見出し（なければ空文字）。photos と同じ順
  cover: string; // 代表写真のファイル名（photos のどれか。空なら1枚目）
  experiments: Experiment[]; // 実験技術（メイク・アイ・造形）
  used: string[]; // 使用材料
  doya: string[];
  gunu: string[];
  score: string; // 総合評価（0〜100 の数字。なければ空文字）
  review: string; // 総評（総合評価のひとこと）
  suggestions: string[]; // 改善提案
  memo: string;
}

// JSON の文字列はそのまま YAML のダブルクォート文字列として読める（: や # を含んでも壊れない）
const quote = (s: string) => JSON.stringify(s);

const list = (key: string, items: string[]) =>
  items.length === 0 ? `${key}:` : `${key}:\n${items.map((i) => `  - ${quote(i)}`).join('\n')}`;

export function buildLogMarkdown(input: LogInput): string {
  return [
    '---',
    `date: ${input.date}`,
    `title: ${quote(input.title)}`,
    list('photos', input.photos),
    ...(input.cover && input.photos.includes(input.cover) ? [`cover: ${quote(input.cover)}`] : []),
    // 見出しが1つもないときは項目ごと書かない
    ...(input.photoCaptions.some(Boolean) ? [list('photoCaptions', input.photos.map((_, i) => input.photoCaptions[i] ?? ''))] : []),
    list('実験技術', input.experiments),
    list('使用材料', input.used),
    list('どやぁ', input.doya),
    list('ぐぬぬ', input.gunu),
    // 評価は入れたときだけ書く
    ...(input.score ? [`総合評価: ${Number(input.score)}`] : []),
    ...(input.review.trim() ? [`総評: ${quote(input.review.trim())}`] : []),
    ...(input.suggestions.length ? [list('改善提案', input.suggestions)] : []),
    '---',
    '',
    input.memo.trim(),
    '',
  ].join('\n');
}

// YAML の値1つを文字列にする（"…" はアプリが書いた JSON 形式、'…' や素の文字列は手書きのログ）
function scalar(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      /* 下へ */
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s.replace(/\s+#.*$/, ''); // 行末のコメントを外す
}

/** [a, "b, c", 'd'] の形のリストを項目に分ける（引用符の中の , では分けない） */
function flowList(raw: string): string[] {
  const inner = raw.trim().slice(1, -1);
  const items: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      if (c === '\\' && quote === '"') {
        cur += c + (inner[++i] ?? '');
        continue;
      }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ',') {
      items.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  items.push(cur);
  return items.map((s) => s.trim()).filter(Boolean).map(scalar);
}

/**
 * Markdown の先頭の設定部分（--- で囲まれた YAML）と本文を読む。
 * 読めるのは「キー: 値」「キー: [項目, 項目]」と、「キー:」の下に「- 項目」を並べる書き方。
 * それ以外の書き方（| や > で複数行にする、値を次の行へ続けるなど）は、読み違えて
 * 上書き保存すると中身が消えるので、読まずにエラーにする。
 */
function parseFrontmatter(text: string) {
  const m = text.replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/);
  if (!m) throw new Error('ファイルの形式を読み取れませんでした。');
  const data: Record<string, string | string[]> = {};
  let key: string | null = null;
  const unsupported = (line: string) =>
    new Error(`アプリでは読めない書き方の行があります：「${line.trim()}」。「キー: 値」か「- 項目」の形に直してください。`);
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = line.match(/^\s*-(?:\s+(.*))?$/);
    if (item) {
      if (!key || !Array.isArray(data[key])) throw unsupported(line);
      (data[key] as string[]).push(scalar(item[1] ?? ''));
      continue;
    }
    const kv = line.match(/^([^\s:#-][^:]*):(?:\s+(.*))?$/);
    if (!kv) throw unsupported(line);
    key = kv[1].trim();
    const value = (kv[2] ?? '').replace(/^#.*$/, '').trim();
    if (/^[|>{]/.test(value)) throw unsupported(line);
    if (value.startsWith('[')) {
      const list = value.replace(/\s+#[^\]]*$/, ''); // ] のあとの行末コメントを外す
      if (!list.endsWith(']')) throw unsupported(line); // 次の行へ続くリスト
      data[key] = flowList(list);
      continue;
    }
    data[key] = value === '' ? [] : scalar(value);
  }
  return {
    arr: (k: string) => (Array.isArray(data[k]) ? (data[k] as string[]) : []),
    str: (k: string) => (typeof data[k] === 'string' ? (data[k] as string) : ''),
    body: m[2] ?? '',
  };
}

/** 制作ログを読み取って入力欄に戻せる形にする */
export function parseLogMarkdown(text: string): LogInput {
  const { arr, str, body } = parseFrontmatter(text);
  return {
    date: str('date'),
    // 以前のログは doll: で書いていたので、そちらも読む
    title: str('title') || str('doll'),
    photos: arr('photos'),
    photoCaptions: arr('photoCaptions'),
    cover: str('cover'),
    // 知らない名前（以前の techniques: の技法など）は読み捨てる。サイトのビルドが止まらないように
    experiments: arr('実験技術').filter((e): e is Experiment => (experiments as readonly string[]).includes(e)),
    // 以前は「使ったもの」「使った材料」という名前だったので、そちらも読む
    used: [...arr('使用材料'), ...arr('使った材料'), ...arr('使ったもの')],
    doya: arr('どやぁ'),
    // 「はて？」は廃止したので、以前のログに残っていればぐぬぬに含める
    gunu: [...arr('ぐぬぬ'), ...arr('はて？')],
    score: str('総合評価'),
    review: str('総評'),
    suggestions: arr('改善提案'),
    memo: body.trim(),
  };
}

/** 複数行の入力を「1行＝1項目」に分ける（空行は捨てる） */
export const splitLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** 日本時間の「今日」（YYYY-MM-DD）と「時刻」（HHmm） */
export function nowInJapan() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}${parts.minute}` };
}
