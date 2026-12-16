# AIチャット監視盤
Agent Lookoutの既存のセッション収集をそのまま利用する、日本語の追加画面です。上流のファイルを書き換えず、Agent Lookoutの横で動作します。Windowsを想定し、macOS/Linuxでも同じNodeコマンドを使えます。
Android APKとAndroid・iPhone向けPWAの接続は [MOBILE.md](MOBILE.md) を参照してください。

## Windowsで起動（PowerShell、Node.js 22.12以上）
1. 別のPowerShellで `npx --yes agent-lookout` を起動。普段すでに動かしている場合は、そのままで構いません。
2. [最新ソース](https://github.com/jagaimoUK/ai-chat-watchboard)を取得し、`server.mjs` のあるフォルダをPowerShellで開いて `node server.mjs`。旧版からの更新は、初回に限り今までのブラウザー・アドレス・ポート（通常は `http://127.0.0.1:4788`）で開いてください。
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
| Android・iOSでだけ開いたチャット | 対応URLを手動登録後、その登録と手動の状態は同じPCへ自動同期 | 登録されたURL。元サービスへのログインは端末ごとに必要 |

Cloudの取得失敗やLookoutの切断を「完了」に変換しません。一度取得できたカードは、取得できなくなると「取得不能」で残します。タイトルはソースが提供する表示名で、本文やトークンは取得しません。端末で実際に使っているコマンド・プロジェクトによって、Lookoutで見える範囲は異なります。PCローカルが既定です。スマホからは MOBILE.md のTailscale Serve経由で接続します（監視盤をLANやインターネットに直接公開しないでください）。

## 任意：Chrome / Edgeで登録を短縮
拡張機能画面から開発者モードを有効にし、展開済みの `extension` フォルダを読み込みます。個別チャットを開いて拡張ボタンをクリックすると、そのタブのタイトルとURLだけを監視盤の登録フォームに入れます。保存はフォームで確認してから。別タブの一覧、本文、Cookieの読み取りや、常時ページ監視は行いません。既定の4788番ポートで使います。

## 保存と自動同期
- Android APKはPC未設定でも端末単独で手動登録を利用できます。単独登録とPC同期登録は別の保存領域です。設定済みのクラウド環境へは、明示確認の上で移行できます。クラウド機能は未配備です。
- PCが同期の親機です。デスクトップは従来のループバック接続、スマホはTailscale ServeによるHTTPSと、設定したTailscaleアカウントの照合を使用します。アプリ独自のパスワードやCLIの認証情報は入力・保存しません。
- 手動登録のチャット名・URL・状態はPCの `bookmarks-v1.json` に保存され、PC・APK・PWAで同期します。自動取得カードの情報は親機が配信し、各端末は最後に取得できた一覧を保持します。AIのチャット本文やCookieは同期しません。
- 旧ブラウザーの登録は、そのブラウザーで更新版を一度開くと追加されます。先に同期された同じ登録や削除済みの登録は上書き・復活しません。旧データは端末側に残します。JSONの読み書きはバックアップ・救済用に残しています。
- 同時に同じカードを編集した場合、先に保存された版を維持します。競合した編集は端末側に残して通知し、必要なら再編集できます。別端末で見えるまで、開いている間の次の更新を待つことがあります。
- PCの保存先は Windows が `%LOCALAPPDATA%\.ai-chat-watchboard`、macOS/Linux が `~/.ai-chat-watchboard` です。保存先を変えるなら `--data-dir=PATH`。同じ保存先を使う親機プロセスは一つにして、バックアップは停止中にフォルダーごとコピーしてください。古いバックアップを書き戻してPC側の記録が巻き戻った場合は、端末側の一覧を上書きせず同期を止めます。復元したデータを確認するまで端末のサイトデータを消去しないでください。公開リポジトリ内を保存先に指定しないでください。

## クラウド同期（未配備）
Cloud Run/Firebaseを設定した場合のみ、PC・Androidで同じアカウントの手動登録を同期できます。収集済みAIタスクの転送やPC不要の自動収集は未対応です。[構成と本番前チェック](docs/cloud-sync.md)・[開発状況](PROJECT-STATUS.md)。

## 確認
`node --test *.test.mjs`。合成データで既存ソース・リンク・PWA、2つのリスナー間の同期、認証・他オリジンの拒否、旧登録・競合・再起動などを確認します。スマホAPKのビルド・配布と実機の確認手順は [MOBILE.md](MOBILE.md) を参照してください。

開発の出発点：[Agent Lookout（MIT）](https://github.com/Olanetsoft/agent-lookout/tree/7fc0fc1596cbc80e1a772f7562abe0a409d8b50b)、[Codex CLI公式リファレンス](https://learn.chatgpt.com/docs/developer-commands?surface=cli)。この追加画面はAgent LookoutのローカルAPIと組み合わせる独立した拡張で、上流の配布物は同梱しません。

## GitHub Actions 完了の観測（クラウド版のみ・既定無効）
既存のCloud Run版に、許可した公開リポジトリのブランチまたは同一リポジトリ内PRを最大2件表示できます。GitHub公式の `workflow_run: completed` を署名付きで受け付け、次の画面更新時にGitHub RESTから対象HEADを読み直します。成功した通知が1件あっても、他のワークフローや必須チェックが済んだとは判断しません。マージ・公開・本番反映は行いません。
- 管理者が承認した場合のみ `WATCHBOARD_GITHUB_CI_TARGETS` を `owner/repo:数値リポジトリID:branch:main` または `owner/repo:数値リポジトリID:pr:123` 形式（最大2件・コンマ区切り）で設定し、32バイト以上のランダムな秘密を `WATCHBOARD_GITHUB_WEBHOOK_SECRET` として管理してください。秘密を配布物・チャット・ブラウザー設定に入れません。両方ない場合は無効です。
- 登録先は既存Cloud Run URLの `/api/github/workflow-run`、JSON、Workflow runsのみ。手動設定と実配備は別途確認します。署名、リポジトリID・名前、workflow run情報を検証し、同じ配送や古い試行を抑止します。同じPRでフォーク由来のHEADは対象外。到着しない通知や接続断があっても、画面を開いている間は既存の更新に合わせ、サーバーは10分単位の取得を続けます。署名通知からの再照会は同一対象1分に1回まで、GitHub呼び出しはプロセスあたり48件/1時間を超えません。取得不能・一部取得は明示します。
- GitHubへは公開情報の読み取りだけを行い、アカウント資格情報やチャット・登録カードとは結合しません。Firestoreには配送の重複防止用の識別子・時刻のみを保持します。Webhook本文・ログは保管せず、PC単独・端末単独モードと同期カードには変更を加えません。
- [GitHubのイベント仕様](https://docs.github.com/en/webhooks/webhook-events-and-payloads#workflow_run)・[署名検証](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries)
