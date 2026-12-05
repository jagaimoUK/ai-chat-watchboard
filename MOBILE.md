# Android APK・Android/iPhone PWA
監視データは今までどおりPCで収集します。APKとPWAは同じ画面・同期処理を使います。APKにだけ必要な通信・外部リンク・通知はプラットフォーム層に分離しており、iPhoneは今のところSafariのPWAで使えます。

## Windowsと端末を接続
1. 最新版のソースをPCへ取得し、[Tailscale](https://tailscale.com/download)をWindowsとスマホに入れて、両方を同じアカウントで接続します。
2. WindowsのPowerShellで次を実行してPC名と既存のServe設定を確認します。別のServeが動いている場合は上書きしないでください。

   ```powershell
   (tailscale status --json | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
   tailscale serve status
   ```

3. PCでAgent Lookoutを起動しておきます（例：別ウィンドウで `npx --yes agent-lookout`）。監視盤フォルダーから次を実行します。ホスト名・メールアドレスはご自身の表示に置き換えます。Codex Cloudも表示するなら `--codex-cloud` を追加します。

   ```powershell
   node server.mjs --mobile-host=pc.example-tail.ts.net --mobile-user=you@example.com
   ```

4. Windowsの管理者PowerShellで `tailscale serve 4789`。TailscaleがHTTPSを有効にするよう案内した場合はその手順に従います。スマホのTailscaleをオンにして、Serveが示すHTTPSの `.ts.net` URLを使います。

**Funnelやポート開放は不要です。** 標準PC用の4788番ではなく、Tailscaleユーザーを照合するスマホ専用4789番だけをServeします。PCのローカルブラウザーは従来どおり `http://127.0.0.1:4788/` です。

## Android APKの場合
PCのURLが未設定なら端末単独モードで起動します。チャットの手動登録・編集・削除・リンクを開く操作はPCなしで利用できます。PCを接続しても単独登録は別に保持し、「このスマホだけで使う」から戻れます。共有メニューから対応する個別チャットURLを監視盤へ送ると登録フォームに入ります。確認して保存するまで登録されません。設定済み環境では単独登録を明示的にクラウドへ移行できますが、クラウドは未配備です。PC不要の自動取得・バックグラウンド通知には未対応です。
1. [GitHub Releases](https://github.com/jagaimoUK/ai-chat-watchboard/releases)で署名付きリリースのAPKをダウンロードします。署名済みのリリースがない間は下のPWAを使ってください。CIの未署名成果物はインストール用ではありません。
2. Androidでインストールしたら「このスマホだけで使う」で開始できます。PCと直接つなぐときだけ、監視盤の設定に上記の `https://…ts.net` を入力します。Tailscaleにログイン済みなら監視盤に別のパスワードは不要です。
3. 更新は同じ配布元の署名済みAPKを上書きインストールします。端末のデータを維持するには旧版を先にアンインストールしないでください。

## PWAの場合
- Android：ChromeでServeのURLを開き、メニューから **ホーム画面に追加** または **インストール**。
- iPhone：Safariで同じURLを開き、共有 → **ホーム画面に追加**。表示される場合は「Webアプリとして開く」をオンにします。
- PC・スマホで旧版にすでに登録していた場合、**それぞれ以前と同じブラウザー／同じURL**で更新版を一度開くと旧登録が同期に入ります。すでに親機にある登録や削除済み登録を上書きしません。APKだけを開いても旧ブラウザーの保管領域は読み取れません。

## オフラインと通知
- オフラインでは最後に同期した一覧が端末に残ります。表示内容は最新ではありません。PC・Tailscale・Serveが動いていれば、再接続時に更新します。初回はオンライン接続が必要です。
- 通知を有効にすると、追跡できる自動取得タスクの明示された完了・停止・失敗を検知します。未検出・取得エラー・単なる待機は完了／停止とみなしません。手動登録したWebチャットの終了は自動判定できません。
- **アプリを開いて更新できるときの通知**です。Androidがアプリを止めている間や常時バックグラウンドでの即時プッシュは対応範囲外です。元チャットを開く先のサービスは端末側で別途ログインしてください。
- キャッシュにはチャット名・URLが含まれます。共有端末では使わないことを推奨します。利用をやめる場合は該当ブラウザーのサイトデータ、またはAndroidのアプリデータを消去できます（未同期の編集も消えます）。

## 署名鍵とGitHub Releases
正式APKの配布には、初回だけ所有者の固定署名鍵をGitHub Actions Secretsへ登録します。[署名・ビルド・配布手順](docs/android-release.md)を参照してください。鍵・パスワードはリポジトリにもチャットにも貼らないでください。

## 最初の実機チェック
1. 以前と同じPCブラウザーから旧登録が表示され、APKにも同期されるか。
2. APKで合成のテスト用リンクを登録し、PCでタイトル・状態を変更。両方向で更新されるか。
3. Tailscaleを切って再起動しても直前の一覧を読めるか。再接続で更新されるか。
4. 許可したアカウント以外で接続すると拒否されるか。PC側のソース切断で完了通知が出ないか。
5. Android実機で通知権限を与え、取得できるタスクの完了または停止を確認。次の同一署名APKで上書き更新後もデータが残るか。

参照：[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) ・ [Capacitor Android](https://capacitorjs.com/docs/android)
