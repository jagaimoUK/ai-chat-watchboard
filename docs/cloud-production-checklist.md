# 本番配備前の確認（変更を行わない）
対象は **ai-chat-watchboard / asia-northeast1** のみ。ほかのプロジェクトやデータベースには適用しない。

## 認証済み端末での現状確認
`node scripts/cloud-preflight.mjs` は現在の `gcloud` の認証で、Firebase、課金の有効状態、Authentication、Firestore既定DBと公開ルールの有無、Webアプリ、APIキー制限、サービス状態を調べます。標準出力は確認結果だけです。識別子と設定値の生データ、アクセストークン、APIキー、UID、請求先情報は出力しません。変更・API有効化・キー発行は行いません。

- 利用者を照合する場合は、その既存Firebaseユーザーのメールをローカル環境変数 `WATCHBOARD_PREFLIGHT_EMAIL` に設定します。複数のWebアプリがある場合は、対象アプリIDをローカル環境変数 `WATCHBOARD_PREFLIGHT_APP_ID` に設定します。メールやアプリIDをGitHubやNotionに記録しないでください。
- 403や404を未設定と断定しないでください。権限不足・未有効・未作成を管理コンソールで切り分けます。Billingの有効状態だけからBlazeを断定せず、Firebaseの表示で確認します。
- スクリプトはキーのAPI制限及びアプリ制限の有無を報告するだけです。利用中のキーに制限を上書きせず、WebとCapacitorの実環境で認証と更新が通ることを確認します。秘密の認証情報をチャットに送らないでください。

## 配備ゲート
1. FirebaseでBlaze、メール／パスワードが有効、既存Webアプリと承認済みユーザー、Firestore Nativeを確認。別用途のデータがある場合や、既存ルールと衝突する場合は止める。
2. 課金アカウントの通貨を確認し、このプロジェクトだけを対象とした月次500円の予算通知を設定する。通知は利用上限ではない。予算設定や配備に新しい課金契約が要る場合は止める。
3. 既存の公開ルールとリリースIDを控え、クライアント直接アクセス拒否を確認する。必要なAPIだけを有効化。専用の実行サービスアカウントを鍵なしで設定。FirestoreのトランザクションとFirebaseユーザー読取に必要な権限だけを許可し、既存のサービスアカウントや他アプリのIAMは変更しない。
4. 最新mainの `cloud/Dockerfile` からビルド。Cloud Runは東京、最小0・サービス全体の最大1、Firebase IDトークン＋許可UIDのサーバー検証を維持。既存トラフィック・リビジョンがある場合は変更前を控え、検証の後だけ切り替える。
5. 合成データで未認証拒否、許可済みアカウント同期、対象外ユーザー拒否、更新・競合と再接続の動作を確認。実ユーザーの既存データは使わない。実環境が合格した後にGitHub Actions Variablesを設定し、既存APKより高いversionCodeと同一署名で公開する。

関連：[Cloud Run エンドユーザー認証](https://docs.cloud.google.com/run/docs/authenticating/end-users)・[Firebase APIキー](https://firebase.google.com/docs/projects/api-keys)・[Google Cloud 予算](https://cloud.google.com/billing/docs/how-to/budgets)
