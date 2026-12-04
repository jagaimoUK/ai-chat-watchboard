# Android APKのビルドと署名

アプリIDは `io.github.jagaimouk.aichatwatchboard` です。更新インストールでアプリ内の同期キャッシュや未同期の変更を維持するには、**毎回同じアプリID・署名鍵を使い、バージョンを上げてください**。いったんアンインストールするとローカルデータは消えます。再接続後にPCへ同期済みの項目は復元されます。

## 署名鍵を初回のみ設定

既存の正式配布鍵があればそれを使用してください。ない場合は、信頼できる手元PCでのみ、たとえば下記で生成します。リポジトリの外へ保存し、暗号化したバックアップを別の安全な場所に保管してください。鍵やパスワードをチャット・Issue・Artifactsへ送らないでください。

WindowsのPowerShellで、リポジトリ外に鍵を作成する例です。既存鍵がある場合は作り直さず使ってください。パスワードは `keytool` の入力欄で設定します。

```powershell
$dir = Join-Path $env:USERPROFILE 'WatchboardSigning'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$key = Join-Path $dir 'watchboard-release.p12'
if (Test-Path -LiteralPath $key) { throw '署名鍵がすでにあります。上書きしません。' }
keytool -genkeypair -storetype PKCS12 -keystore $key -alias watchboard -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=AI Chat Watchboard Release'
keytool -list -v -keystore $key -alias watchboard
```

GitHubの対象リポジトリ → Settings → Secrets and variables → Actions → **Repository secrets**に次の5点を保存します。

| 名前 | 値 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | PKCS#12ファイルのBase64。PowerShellなら `[Convert]::ToBase64String([IO.File]::ReadAllBytes($key))` の結果 |
| `ANDROID_KEYSTORE_PASSWORD` | キーストアのパスワード |
| `ANDROID_KEY_ALIAS` | 上記例では `watchboard` |
| `ANDROID_KEY_PASSWORD` | 鍵のパスワード。keytoolで作ったPKCS#12では通常キーストアと同じ |
| `ANDROID_SIGNER_SHA256` | `keytool -list -v` の証明書の SHA256。コロンと空白を除いた64桁 |

Base64は暗号化ではありません。中身をGitHub ActionsのSecret欄以外へ貼らないでください。GitHub CLIを使う場合は、PowerShellで表示せず直接送信できます： `[Convert]::ToBase64String([IO.File]::ReadAllBytes($key)) | gh secret set ANDROID_KEYSTORE_BASE64 --repo jagaimoUK/ai-chat-watchboard`。鍵を紛失しても同じIDで異なる鍵のAPKを上書きインストールすることはできません。GitHub上の設定後も手元の安全なバックアップが必要です。

## 配布手順

1. GitHubで `main` の `package.json` バージョンを確認します。更新時は `package.json` とlockを揃えてバージョンを必ず上げます（`npm version 0.3.1 --no-git-tag-version` 等）。
2. Actions → **Android signed release** → **Run workflow** を開き、`main` とバージョン（例 `0.3.0`、先頭の `v` なし）を指定します。タグを先に作成しないでください。
3. CIと署名・証明書の照合が成功すると、[Releases](https://github.com/jagaimoUK/ai-chat-watchboard/releases) に `v0.3.0` と `ai-chat-watchboard-0.3.0.apk`、`SHA256SUMS.txt` が作成されます。スマホから APK を開きます。Androidが要求する場合のみ、使用したブラウザーにアプリインストールを一時的に許可します。
4. CIでは署名済みAPKだけをReleaseに載せます。PRは署名なしのビルド確認のみ。Debug APKを配布版の代わりにインストールすると署名が異なるため、データを保持したまま配布版に移行できません。

## 開発用ローカルビルド

Node 22.12+、JDK 21、Android SDK Platform 36 / Build Tools 36.0.0を準備します。
```sh
npm ci
npm test
npm run test:browser
npm run android:sync
cd android
./gradlew :app:assembleDebug
```
Android Studioで開く場合も、先に `npm run android:sync` で既存Web画面とプラグインをコピーしてください。端末は Android 8（API 26）以降を対象にし、最新のAndroid System WebViewを推奨します。

端末での確認項目: APKをインストールし、Windows・Android双方の登録／編集が同期されること、オフラインでアプリを再起動して最後の一覧が読めること、同じ鍵の次版を上書きしてキャッシュが保持されること、画面を開いている間の完了・停止通知が許可後に届くこと。PC版PWA/AndroidのTailscale Serve接続と別アカウントの拒否も確認してください。手順は [MOBILE.md](../MOBILE.md) を参照。
