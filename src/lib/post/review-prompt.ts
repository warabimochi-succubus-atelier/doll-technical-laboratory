// 投稿前に AI（Claude など）へ写真と一緒に貼り付けて、改善提案を出してもらうためのプロンプト。
// 投稿画面の「改善提案用にコピー」ボタンで、本人が書いた 試したこと・どやぁ・ぐぬぬ を入れてクリップボードに入る。
// どやぁ／ぐぬぬ は本人の記録として残し、AI には次の一手（改善提案）だけを頼む。
// 改善提案は、本人が どやぁ／ぐぬぬ で気付けなかった点を中心に、気付けなかった点と次の一手が1文で分かる形でもらう。
// 自分で気付いたことの原因は本人がぐぬぬに書く方が正確なので、AI には原因の見立てを頼まない。
// ふだんはアイを評価から外す（市販のアイのため）。「アイも自作」にしたときだけ、アイも見てもらう
// 造形は写真からはヘッドの元の形と見分けられないので評価しない。試したことに造形を書いたときだけ見てもらう

export interface ReviewRecord {
  tried: string[]; // 試したこと（狙い）
  doya: string[];
  gunu: string[];
  selfMadeEye: boolean;
}

const section = (label: string, items: string[]) =>
  `【${label}】\n${items.length ? items.map((i) => `・${i}`).join('\n') : '（なし）'}`;

export const reviewPrompt = (r: ReviewRecord) => `このドールメイク${r.selfMadeEye ? 'とアイ' : ''}の写真と、制作した本人の記録です。
記録を踏まえて、本人が気付けなかった点を中心に、次の制作に向けた改善提案をしてください。

${section('試したこと（狙い）', r.tried)}

${section('どやぁ（うまくいったこと）', r.doya)}

${section('ぐぬぬ（苦戦したこと）', r.gunu)}

以下のとおり回答してください。
・「改善提案」の見出しの下に、簡潔な箇条書きで3～5項目
・中心は、どやぁ・ぐぬぬに書かれていない、本人が気付けなかった点にする
・1項目は、気付けなかった点と次の一手が分かる自然な1文にし、「→」などの記号で区切らない。40文字以内に収め、いやらしさが無いようにする（例：目尻の線の高さが左右で違うので、終点に先に印を付けてから引く）
・ぐぬぬに書いたことは本人が気付けているので、具体的な手順が必要なものだけ1～2項目までにする
・狙いとして書いた表現は欠点として扱わず、狙いに近づける方向で提案する
・${r.selfMadeEye ? 'アイも自作なので、アイ（虹彩の表現、メイクとの組み合わせ）についての提案も含める' : 'アイとの組み合わせは評価しない'}
・顔の形（造形）はヘッドの元の形として扱い、評価しない。試したことに造形のことが書いてあるときだけ、その部分について提案する
・技術面（左右バランス、線の精度、色使い、完成度）と、キャラクター性（雰囲気、表情、世界観、魅力）の両方から見る
・否定的になりすぎず、客観的かつ建設的に。厳しめでお願いします`;

// コピーのあとに開く AI のページ（iPhone で Claude アプリが入っていればアプリが開く）
export const REVIEW_URL = 'https://claude.ai/new';

// 改善提案以外の見出し（AI が頼まれなくても書いてきたときに、改善提案へ混ざらないよう読んで捨てる）
const OTHER_HEADINGS = /^(良い点|よい点|良かった点|いい点|気になった点|気になる点|悪い点|課題|総合評価|総評|点数|評価)/;
const SUGGESTION_HEADING = /^(改善提案|改善案|改善点|次の一手)/;
const BULLET = /^\s*(?:[-*+・•●◦▪]|\d+[.)．、])\s*/;

/** 行頭の「・」「*」「-」「1.」や、Markdown の ** と # を外す */
const clean = (line: string) => line.replace(/\*\*|__/g, '').replace(/^\s*#+\s*/, '').replace(BULLET, '').trim();

/** 見出しの言葉のあとに中身が続いていなければ見出しの行（「良い点は…」で始まる文を見出しと間違えない） */
const isHeading = (line: string, re: RegExp) => re.test(line) && !line.replace(re, '').replace(/^[\s:：]+/, '');

/**
 * AI の答えから改善提案を取り出す。
 * 「改善提案」の見出しの下の行を拾う。見出しがない答えなら、箇条書きの行をすべて拾う。
 */
export function parseSuggestions(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let inSection = false;
  let sawHeading = false;
  for (const raw of lines) {
    // 「---」などの区切り線で項目はおわり（そのあとの「ほかにも聞いてください」などを拾わない）
    if (/^\s*([-=_*])(\s*\1){2,}\s*$/.test(raw)) {
      inSection = false;
      continue;
    }
    const line = clean(raw);
    if (!line) continue;
    if (isHeading(line, SUGGESTION_HEADING)) {
      inSection = sawHeading = true;
      continue;
    }
    // 「総合評価：66点」のように中身が続く見出しもあるので、総合評価・点数は中身があっても見出しとみなす
    if (isHeading(line, OTHER_HEADINGS) || /^(総合評価|点数)/.test(line)) {
      inSection = false;
      continue;
    }
    if (inSection) out.push(line);
  }
  if (sawHeading) return out;
  return lines.filter((l) => BULLET.test(l)).map(clean).filter(Boolean);
}
