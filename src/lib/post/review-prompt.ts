// 投稿前に AI（Claude など）へ写真と一緒に貼り付けて、メイクを評価してもらうためのプロンプト
// 投稿画面の「評価用にコピー」ボタンでクリップボードに入る。
// ふだんはアイを評価から外す（市販のアイのため）。「アイも自作」にしたときだけ、アイも評価してもらう
export const reviewPrompt = (selfMadeEye: boolean) => `${selfMadeEye ? 'このドールメイクとアイを評価してください。' : 'このドールメイクを評価してください。'}

以下の項目を簡潔な箇条書きで回答してください。文章は25文字程度に収め、いやらしさが無いようにしてください。${
  selfMadeEye
    ? 'アイも自作なので、メイクとあわせてアイ（虹彩の表現、メイクとの組み合わせ）も評価してください。'
    : 'アイとの組み合わせは評価しないでください。'
}良い点と気になった点の数に差をつけてください。厳しめでお願いします。

・良い点
・気になった点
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
  suggestions: string[]; // 改善提案
}

// 見出しの言葉と、振り分け先（AI によって言い方が少し変わるので、似た言い方も拾う）
// 総合評価はやめたが、AI が勝手に付けたときに前の項目へ混ざらないよう、見出しとして読んで捨てる
const HEADINGS: [RegExp, keyof ParsedReview | 'skip'][] = [
  [/^(良い点|よい点|良かった点|いい点)/, 'doya'],
  [/^(気になった点|気になる点|悪い点|課題)/, 'gunu'],
  [/^(改善提案|改善案|改善点)/, 'suggestions'],
  [/^(総合評価|総評|点数)/, 'skip'],
];

/** 行頭の「・」「*」「-」「1.」や、Markdown の ** と # を外す */
const clean = (line: string) =>
  line
    .replace(/\*\*|__/g, '')
    .replace(/^\s*#+\s*/, '')
    .replace(/^\s*(?:[-*+・•●◦▪]|\d+[.)．、])\s*/, '')
    .trim();

/** AI の評価の答えを、どやぁ・ぐぬぬ・改善提案に振り分ける */
export function parseReview(text: string): ParsedReview {
  const out: ParsedReview = { doya: [], gunu: [], suggestions: [] };
  let section: keyof ParsedReview | 'skip' | null = null;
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
      const rest = line.replace(heading[0], '').replace(/^[\s:：]+/, '');
      // 見出しだけの行を見出しとして扱う（「良い点は…」で始まる文を見出しと間違えない）。
      // 総合評価は「総合評価：66点」のように中身が続いても見出しとみなす
      if (!rest || heading[1] === 'skip') {
        section = heading[1];
        continue;
      }
    }
    if (section && section !== 'skip') out[section].push(line);
  }
  return out;
}
