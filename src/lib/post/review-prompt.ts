// 投稿前に AI（Claude など）へ写真と一緒に貼り付けて、メイクを評価してもらうためのプロンプト
// 投稿画面の「評価用にコピー」ボタンでクリップボードに入る
export const REVIEW_PROMPT = `このドールメイクを評価してください。

以下の項目を簡潔な箇条書きで回答してください。文章は25文字程度に収め、いやらしさが無いようにしてください。アイとの組み合わせは評価しないでください。良い点と気になった点の数に差をつけてください。厳しめでお願いします。

・良い点
・気になった点
・総合評価（100点満点）
・改善提案

技術面（左右バランス、線の精度、色使い、完成度）と、
キャラクター性（雰囲気、表情、世界観、魅力）の両方を評価してください。

評価は否定的になりすぎず、改善の余地がある点は客観的かつ建設的に指摘してください。
「良い点」と「気になった点」はそれぞれ3～5項目程度にまとめてください。`;

// コピーのあとに開く AI のページ（iPhone で Claude アプリが入っていればアプリが開く）
export const REVIEW_URL = 'https://claude.ai/new';

export interface ParsedReview {
  doya: string[]; // 良い点
  gunu: string[]; // 気になった点
  score: string; // 総合評価の点数（見つからなければ空文字）
  review: string; // 総合評価のコメント
  suggestions: string[]; // 改善提案
}

type Section = 'doya' | 'gunu' | 'score' | 'suggestions';

// 見出しの言葉と、振り分け先（AI によって言い方が少し変わるので、似た言い方も拾う）
const HEADINGS: [RegExp, Section][] = [
  [/^(良い点|よい点|良かった点|いい点)/, 'doya'],
  [/^(気になった点|気になる点|悪い点|課題)/, 'gunu'],
  [/^(総合評価|総評)/, 'score'],
  [/^(改善提案|改善案|改善点)/, 'suggestions'],
];

/** 行頭の「・」「*」「-」「1.」や、Markdown の ** と # を外す */
const clean = (line: string) =>
  line
    .replace(/\*\*|__/g, '')
    .replace(/^\s*#+\s*/, '')
    .replace(/^\s*(?:[-*+・•●◦▪]|\d+[.)．、])\s*/, '')
    .trim();

/** 点数を探す（「66点」「66 / 100」「66」の形） */
const findScore = (s: string) => s.match(/(\d{1,3})\s*点/)?.[1] ?? s.match(/(\d{1,3})\s*[/／]\s*100/)?.[1] ?? s.match(/^(\d{1,3})$/)?.[1];

/** AI の評価の答えを、どやぁ・ぐぬぬ・総合評価・改善提案に振り分ける */
export function parseReview(text: string): ParsedReview {
  const out: ParsedReview = { doya: [], gunu: [], score: '', review: '', suggestions: [] };
  const comment: string[] = [];
  let section: Section | null = null;
  for (const raw of text.split(/\r?\n/)) {
    // 「---」などの区切り線で項目はおわり（そのあとの「ほかにも聞いてください」などを拾わない）
    if (/^\s*([-=_*])(\s*\1){2,}\s*$/.test(raw)) {
      section = null;
      continue;
    }
    const line = clean(raw);
    if (!line) continue;
    const heading = HEADINGS.find(([re]) => re.test(line));
    if (heading) {
      // 見出しのあとに「：66点」のように中身が続くことがある
      const rest = line.replace(heading[0], '').replace(/^[\s:：]+/, '').replace(/[\s:：]+$/, '');
      // 見出しだけの行か、総合評価に点数が続く行だけを見出しとして扱う（「良い点は…」で始まる文を見出しと間違えない）
      if (!rest || heading[1] === 'score') {
        section = heading[1];
        if (rest) {
          const score = findScore(rest);
          if (score && !out.score) out.score = score;
          else comment.push(rest);
        }
        continue;
      }
    }
    if (!section) continue; // 見出しより前の前置きは捨てる
    if (section === 'score') {
      const score = !out.score && findScore(line);
      if (score) out.score = score;
      else comment.push(line);
    } else {
      out[section].push(line);
    }
  }
  if (out.score && Number(out.score) > 100) out.score = '';
  out.review = comment.join('\n');
  return out;
}
