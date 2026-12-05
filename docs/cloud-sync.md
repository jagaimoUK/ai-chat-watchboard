# クラウド同期（第2段階、未配備）
PC/Tailscale用の同期と別のAPI。Android単独・PC単独を廃止しない。現時点はサーバー基盤のみであり、スマホ・PCのログイン画面、アカウント作成、クラウド接続モード、PWA公開、自動収集は未実装。既存データを送信する処理も追加していない。

## 設計
- Firebase Authentication の ID token を Admin SDK で失効確認込みで検証。個人利用の初期版は明示的 UID 許可リストを要求する。
- UID の SHA-256 を Firestore のドキュメント識別子とし、リクエスト本文・URLから別ユーザーを指定させない。
- GET/POST /api/sync は既存クライアントと同じ entries/revision/ops/results 形式。競合、削除履歴、再送処理をディスク版と共通化。Firestore トランザクションにより複数インスタンスからの更新を直列化する。
- Firestore の 1 MiB ドキュメント制限に対して 800 KiB の直列化済み状態上限を採用。超過時は 409 で更新拒否し、勝手に古い登録を削除しない。上限到達時の分割ストレージへの移行は後続課題。
- ブラウザーからのクロスオリジン接続・Cookie認証は未対応。将来のPWAは同一オリジン配信と厳格なオリジン検証を別途実装する。
- Firebase サービスアカウント鍵は作成・配布せず、Cloud Run の実行サービスアカウントと ADC を使用。公開リポジトリへ UID、チャット情報、鍵、トークンを追加しない。

## 配備前の作業（まだ実施しない）
1. 専用 Firebase/GCP プロジェクトを用意し、認証プロバイダー、Firestore Native、予算通知を設定。既存別アプリのDBは再利用しない。
2. Firestore のクライアントアクセスを拒否するルールと、stateJson フィールドのインデックス除外を設定。Admin SDK 用に必要最小限の権限を持つサービスアカウントを用意。
3. cloud/package.json の依存をインストールしてロックファイルを生成・レビューし、Dockerfile を npm ci に切り替える。脆弱性・コンテナビルド確認後、リポジトリルートをコンテキストに cloud/Dockerfile をビルドする。
4. Cloud Run HTTPS にデプロイする際は WATCHBOARD_FIREBASE_PROJECT と WATCHBOARD_ALLOWED_UIDS を環境変数で設定。Firebase ID token を検証するAPIなので Cloud Run IAM の公開呼び出し設定が必要だが、APIの認証は必須。最大インスタンス・レート制限等を設定し課金リスクを確認。
5. Firebase 実プロジェクトまたはエミュレーターの専用テストエントリで、失効・他ユーザー拒否・並行更新・上限・再起動を検証。現状のテストは Firebase/Firestore の模擬実装であり実接続の代替にはならない。

## 次の段階
PC・Androidで認証したユーザーごとにキャッシュと同期キューを分離し、ログアウト時の画面・メモリ消去、端末単独/PC同期データからの明示的な競合保護付き移行を実装する。認証トークンを localStorage やログへ保存しない。同期間隔は起動時・変更時・再接続時を優先し、必要なら緩やかな更新とする。

## 第3段階のクライアント（未配備）
PCは専用Cloud RunのHTTPS URLから、AndroidはAPK内の「クラウドで利用する」から専用Firebaseアカウントでログイン。既存PC/Tailscaleとは別画面。WATCHBOARD_CLOUD_ORIGIN（正規run.app origin）とWATCHBOARD_FIREBASE_WEB_API_KEY（公開設定値）をCloud Run環境変数とAPKステージングに同一値で設定。未設定APKはクラウド利用不可。リリースワークフローへの設定注入は未実装。認証先は固定Google Firebase REST、トークン送信先は固定配備先。トークンはメモリのみ、期限切れや再起動で再ログイン。アカウント別キャッシュはログアウト後も残るため共有端末には不向き。ログイン中の通信断は閲覧可能だがオフライン再起動後閲覧は未対応。自動移行・PC自動取得の転送、PWAインストール、トークン更新、実Firebase・Android実機は残課題。管理者が専用ユーザーを準備する。Google OAuth/登録画面は未実装。

## 第4段階: 既存登録の移行とPR #2統合
Android単独ストアとPC直接接続を統合。クラウドログイン後「この端末の既存登録を移行」を明示操作し、対象アカウントと件数を確認して追加。元の登録は削除しない。PC接続データは接続元の通常同期が成功し、未同期・競合がない場合だけ移行する。Androidでは現在選択中の単独または直接接続モードが移行元。クラウド側の既存・削除済みカードは優先。クラウド同期を以前のPC登録へ書き戻す処理はない。PC起動環境に WATCHBOARD_CLOUD_ORIGIN と WATCHBOARD_FIREBASE_WEB_API_KEY を設定し、Cloud Runの WATCHBOARD_MIGRATION_ORIGIN に実際のループバック origin（例 http://127.0.0.1:4788）を一つ指定。指定originのみ /api/sync CORSを許可し、Bearer認証は必須。Tailscale PWAからの移行は未対応。旧アカウントの同期中にログアウトしても別アカウントの認証で再送しないよう各リクエストをガード（送信済み要求は取り消せない）。地域付きCloud Run URL対応。認証自動更新、実環境・実機検証、配布は未実施。
