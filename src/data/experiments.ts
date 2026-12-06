// 制作ログの「実験技術」で選べるもの（表示順）。
// 技術リストの技法は細かすぎて投稿のたびに選びきれないので、ログでは大まかな分野だけを選ぶ。
// 名前を変えるときは、src/content/logs/ の「実験技術」も直す（直さないとビルドが止まる）。
export const experiments = ['メイク', 'アイ', '造形'] as const;

export type Experiment = (typeof experiments)[number];
