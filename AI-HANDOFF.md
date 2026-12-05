# AI-HANDOFF
[AI-HANDOFF v1]

- [現在の進捗・確認待ち](PROJECT-STATUS.md)
- [クラウド配備ゲート・切り戻し](docs/cloud-sync.md)
- [Android署名・配布](docs/android-release.md)
- 監視対象へ指示・操作の送信はしない。SDK/API/CLIの認証は公式手段に限る。チャット本文、資格情報、Cookieや個人データを収集・公開しない。
- 確認の入口: `npm ci && npm test && npm run test:browser`。専用CIがCloudイメージと未署名Android APKをビルド。Firestore模擬・Androidブリッジ模擬の結果を実Firebase・実機として扱わない。
