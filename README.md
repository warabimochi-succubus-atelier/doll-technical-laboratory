# どーる技術研究室 (doll-technical-laboratory)

技法を試し、その結果を記録するための研究室サイト。Astro 製。
コンセプトの元メモは [docs/concept.md](docs/concept.md)、運用方針の原文は [docs/policy.md](docs/policy.md)。
サイト上では「この研究室について」（`src/pages/about.astro`）にこの2つをまとめて掲載しています。
iPhone から制作ログを投稿するアプリの仕様は [docs/posting-app-spec.md](docs/posting-app-spec.md)。

> **このリポジトリについて**
> わらびもちサキュバス工房が自分の制作記録のために作っている、個人専用のサイトです。
> ほかの人が自分のサイトとして使うことを想定したテンプレートや、一般向けのアプリではありません。
> 投稿アプリも、このサイトとこのリポジトリだけで使う前提で作っています。
> そのため、汎用的な使い方のサポートや機能の要望には対応していません。
> 公開サイト：https://warabimochi-succubus-atelier.github.io/doll-technical-laboratory/

## 開発

Node.js 22.23.4 以上が必要です（Astro 7 の要件）。

```sh
npm install
npm run dev     # http://localhost:4321/doll-technical-laboratory/
npm run build   # dist/ に静的サイトを出力（毎回すべてのログを読み直してチェックする）
```

## 公開

`main` に push すると、GitHub Actions（`.github/workflows/deploy.yml`）がビルドして GitHub Pages に公開します。

- 公開URL：https://warabimochi-succubus-atelier.github.io/doll-technical-laboratory/
- サイトはこの `/doll-technical-laboratory/` の下に置かれるため、ページ内のリンクや画像は
  `href="/logs/"` と直接書かず、`src/lib/url.ts` の `url('/logs/')` を通して書きます。

## 投稿アプリ（/post/）

iPhone から写真付きの制作ログを投稿するための、自分専用の Web アプリです。
https://warabimochi-succubus-atelier.github.io/doll-technical-laboratory/post/
（ナビゲーションには出しておらず、検索エンジンにも載せない設定です）

1. GitHub で [Fine-grained Personal Access Token](https://github.com/settings/personal-access-tokens/new) を作る
   - Repository access：このリポジトリだけ
   - Permissions：Contents を Read and write（ほかは付けない）
   - 有効期限：あり（切れたら作り直して入れ直す）
2. iPhone の Safari で上の URL を開き、右上の ⚙ にトークンを入力して「確認して保存」
3. 共有ボタン →「ホーム画面に追加」すると、アプリのように全画面で使える

投稿すると、写真（長辺1600px・JPEG・位置情報なし）とログが 1 コミットで `main` に追加され、数分でサイトに反映されます。
「過去の投稿」から、投稿済みのログを編集・削除できます（写真の追加・削除も可。削除しても Git の履歴には残ります）。
手元でも作業する場合は、アプリで投稿・編集したあと `git pull` で取り込んでから作業してください。
トークンは端末のブラウザ内にだけ保存され、GitHub API 以外には送られません。
コードは `src/pages/post/` と `src/lib/post/`。

## コンテンツの追加

### 制作ログを追加する — `src/content/logs/<日付>.md`

> 今ある `2026-11-18.md`・`2026-11-19-2130.md`・`2026-12-01.md` は、表示確認用の**ダミーデータ**です（実際の制作記録ではありません）。
> 本物のログを書き始めたら、`public/images/logs/2026-11-19-2130-*.jpg`（ダミー写真）と一緒に削除してください。

```md
---
date: 2026-12-10
title: DD桜
photos:              # public/images/logs/ に置いた写真のファイル名（省略可）
  - 2026-12-10-1.jpg
cover: 2026-12-10-1.jpg  # 代表写真（トップと一覧のサムネイル）。photos のどれか。省略すると1枚目
photoCaptions:       # 写真ごとの短い見出し（photos と同じ順。なければ ""。省略可）
  - 下塗り
実験技術:            # メイク・アイ・造形のどれか（複数可・省略可）
  - メイク
使用材料:            # 道具も含めて1行ずつ（省略可）
  - アクリル絵の具
どやぁ:              # 成功。感想を1行ずつ
  - 細い線が安定して引けた
ぐぬぬ:              # 苦戦（どちらも空欄・省略可）
  - ぼかしの左右の濃さが揃わなかった
---
写真や細かいメモ（任意）
```

- 写真はログ詳細で同じ大きさの格子状に並び、タップで拡大できます。1枚目は一覧とトップのサムネイルになります。
- `photos` の写真が見つからないとき、`実験技術` にメイク・アイ・造形以外を書いたときは、ビルドが止まります（打ち間違えたまま公開されないように）。
- 同じ日に複数書くときは、ファイル名を `2026-12-10-2130.md` のように「日付-時刻」にします。
- 研究成果（どやぁ・ぐぬぬ）の数はトップページの★（＝延べ数、分母なし）に反映されます。
- 実験技術は、細かい技法では選びきれないので3つの分野だけにしています（以前あった技術リストはなくしました）。選べるものは `src/data/experiments.ts` で決めています。以前の `techniques:` が残っているとビルドが止まるので、`実験技術` に書き換えてください。
- 「はて？」は廃止しました。古いログに中身が残っているとビルドが止まるので、ぐぬぬに移してください。
- 2つの言葉を変えるときは `src/data/reactions.ts` と `src/content.config.ts` を直します。

## ページ構成

| URL | 内容 |
| --- | --- |
| `/` | ヒーロー画像・コンセプト・どやぁ／ぐぬぬの★・最近のログ |
| `/logs/` | 制作ログ一覧（新しい順に10件ずつ。2ページ目以降は `/logs/page/2/` など。件数は `src/lib/pagination.ts` で変更） |
| `/logs/<日付>/` | ログ詳細（写真ギャラリー・実験技術・使用材料・研究成果） |
| `/about/` | この研究室について（研究理念・研究の進め方・研究分野） |
| `/post/` | 投稿アプリ（ナビゲーションには出さない。ホーム画面に追加して使う） |
