# Android版の使い方（iPhoneと共通のPWA）
この版はストアやAPKを使わず、ブラウザーからホーム画面に追加するアプリです。監視のデータ収集は今までどおりPCで行い、スマホは同じ画面を表示します。Android用とiPhone用に別々のアプリを作らない設計です。

## 最初の1回：WindowsとAndroidを接続
1. [Tailscale](https://tailscale.com/download)をWindowsとAndroidに入れ、両方を同じアカウントで接続。起動済みの他のServe設定がある場合は、上書きせず確認してください。
2. ZIPを展開し、WindowsのPowerShellで展開先の `ai-chat-watchboard-mobile` を開きます。Agent Lookoutが止まっている場合、別ウィンドウで `npx --yes agent-lookout` を起動。
3. Windowsの管理者PowerShellで自分のPCの名前を確認します（WSLのシェルではありません）。

   ```powershell
   (tailscale status --json | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
   tailscale serve status
   ```

4. 通常のPowerShellで、次の例にあるPC名とメールアドレスを**自分のTailscaleの表示に置き換え**て、監視盤を起動します。Codex Cloudも表示したければ最後に `--codex-cloud` を追加します。

   ```powershell
   node server.mjs --mobile-host=pc.example-tail.ts.net --mobile-user=you@example.com
   ```

5. 管理者PowerShellで次を実行。HTTPSの有効化が必要と表示された場合はTailscaleの案内に従ってください。

   ```powershell
   tailscale serve 4789
   ```

6. Serveに表示された `https://…ts.net` をAndroidのChromeで開きます。右上メニューから **ホーム画面に追加**（表示によっては **インストール**）。監視盤の「ホーム画面に追加」ボタンでも案内を開けます。

確認：Androidのホーム画面から開き、PCと同じ自動取得のチャット一覧を表示し、Webチャットの「チャットを開く」で元ページへ戻れれば成功です。PC版は従来どおり `http://127.0.0.1:4788/`。Serveを止めるには手順5のPowerShellでCtrl+C。

## iPhoneを追加するとき
同じTailscaleアカウントで接続し、同じURLをSafariで開き、共有 → **ホーム画面に追加**。表示される場合は「Webアプリとして開く」を有効にします。iPhone用に別ビルドする必要はありません。Apple端末での実機確認は今後の確認項目です。

## 安全性・使える範囲
- PC・ローカル収集・Tailscale接続・Serveを起動中だけ、最新の状況を確認できます。画面を閉じている間のバックグラウンド監視通知はこの版にはありません。オフライン時は画面だけ開けます。
- PC側はループバックのみ。スマホ用ポート4789はTailscale Serveから渡された指定ユーザーのIDを確認し、それ以外は拒否します。**Funnel、ポート開放、共有Tailnetへの公開は使わないでください。** 標準PC版のポート4788ではなく、スマホ専用4789をServeしてください。
- Webチャットの手動登録はブラウザーごとの保存です。PCで登録済みなら「リンクを別端末へ移す」でJSONを書き出し、スマホで取り込みます。自動同期ではありません。
- Windowsのターミナルなどに直接移動できないローカル作業にはセッションIDを表示します。ChatGPT等のWebリンクやCodex Cloudは元ページを開けます。元サービスへのログインは別途必要です。

参照：[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) ・ [PWAのインストール（MDN）](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
