# AIチャット監視盤 0.2
Agent Lookoutの既存のセッション収集をそのまま利用する、日本語の追加画面です。上流のファイルを書き換えず、Agent Lookoutの横で動作します。Windowsを想定し、macOS/Linuxでも同じNodeコマンドを使えます。
 Android・iPhone向けのホーム画面への追加と接続手順は [MOBILE.md](MOBILE.md) を参照してください。

## Windowsで起動（PowerShell、Node.js 22.12以上）
1. 別のPowerShellで `npx --yes agent-lookout` を起動。普段すでに動かしている場合は、そのままで構いません。
2. ZIPを展開し、`server.mjs` のあるフォルダをPowerShellで開いて `node server.mjs`。
3. ブラウザーで http://127.0.0.1:4788/ を開きます。Agent Lookout本体は通常 http://127.0.0.1:4777/ です。
4. Codex Cloudも自動表示するなら、普段のCodex CLIでログイン済みの同じ環境から、監視盤を `node server.mjs --codex-cloud` で起動。最初に `codex cloud list --json --limit 20` が手元で動くことを確かめてください。ログインは監視盤の外で行います。
5. ChatGPT・Gemini・Claude等のWebチャットは、個別URLをコピーし「Webチャットのリンクを登録」に貼ります。タイトル・状態をいつでも編集できます。

Windowsで起動したAIはWindows側のAgent Lookout、WSLで起動したAIはWSL側のAgent Lookoutで検出を確認してください。Windows/WSLをまたぐ詳細は上流のガイド参照。ポートを変える場合は `--port=4789`、Lookoutのポートを変えている場合は `--lookout-port=4778`。

## どこまで自動か
| 対象 | 状態の取得 | 元の作業に戻る |
| --- | --- | --- |
| Codex、Claude Code、Antigravity（CLI/ローカルアプリ）、Gemini CLI | Agent LookoutのGET /api/sessions。上流が読めるセッションのみ | セッションIDをコピー、またはLookout本体で探す。ローカルに共通の公開URLはない。Jump対応は元のLookoutに従う |
| Codex Cloud | 任意の `codex cloud list --json --limit 20`。最大20件、取得間隔は最短60秒 | CLIが返す元タスクURL |
| ChatGPT（Work含む、個別URLがある場合）、Gemini Web、Claude Web、Claude Code Web、Antigravity Remote | リンク登録。状態は手動。Webの実行中・完了の自動判定は行わない | 個別チャットURL |
| Android・iOSでだけ開いたチャット | 登録に使えるURLがある場合のみ（自動同期ではない） | 登録されたURL。別端末での利用にはそのサービスへのログインが必要 |

Cloudの取得失敗やLookoutの切断を「完了」に変換しません。一度取得できたカードは、取得できなくなると「取得不能」で残します。タイトルはソースが提供する表示名で、本文やトークンは取得しません。端末で実際に使っているコマンド・プロジェクトによって、Lookoutで見える範囲は異なります。PCローカルが既定です。スマホからは MOBILE.md のTailscale Serve経由で接続します（監視盤をLANやインターネットに直接公開しないでください）。

## 任意：Chrome / Edgeで登録を短縮
拡張機能画面から開発者モードを有効にし、展開済みの `extension` フォルダを読み込みます。個別チャットを開いて拡張ボタンをクリックすると、そのタブのタイトルとURLだけを監視盤の登録フォームに入れます。保存はフォームで確認してから。別タブの一覧、本文、Cookieの読み取りや、常時ページ監視は行いません。既定の4788番ポートで使います。

## 確認
`node --test watchboard.test.mjs`。合成データでローカル収集、Cloud出力形式、直リンク、切断時の表示データ、HTTP画面・読み取り専用境界を検証します。実アカウント・Windowsのアダプター検出は利用者PCにて確認してください。Webリンクの登録は各ブラウザーのローカル保存で、端末間共有はしません。

開発の出発点：[Agent Lookout（MIT）](https://github.com/Olanetsoft/agent-lookout/tree/7fc0fc1596cbc80e1a772f7562abe0a409d8b50b)、[Codex CLI公式リファレンス](https://learn.chatgpt.com/docs/developer-commands?surface=cli)。この追加画面はAgent LookoutのローカルAPIと組み合わせる独立した拡張で、上流の配布物は同梱しません。
