# GPF 2026 Judge Play

グランプリファイナル2026を題材にした非公式ファン向け採点モックです。Vite、React、TypeScript、Tailwind CSSを使用しています。

## 開発

Node.js 20.19以降が必要です。

```sh
npm install
npm run dev
```

型チェックと本番ビルド:

```sh
npm run build
```

## 構成

- `src/data/gpf_entries_full.json`: 既存4カテゴリ、SP/FS計48演技と大会スケジュール
- `src/data/demo_open_entries.json`: 操作体験専用のOPEN（FSのみ）・架空選手6名
- `src/data/sov_master.json`: 要素の基礎点・GOE係数マスター
- `src/types/competition.ts`: 大会・エントリー・予定要素の型
- `src/types/scoring.ts`: SOV・採点データの型
- `src/lib/scoringEngine.ts`: SOV参照、要素別GOE、TES/PCS/TSSの計算
- `src/lib/firebase.ts`: 環境変数からのFirebase初期化と匿名認証
- `src/lib/scoreRepository.ts`: 採点ログの保存とFirestore集計値の取得
- `src/lib/elementParser.ts`: 要素コード解析、ジャンプ編集、スピンVマーク
- `src/hooks/useAggregatedStats.ts`: Firebase設定時はFirestore統計、未設定時はモック統計を使用
- `backup_mock.html`: 移行前の単体HTMLモック（Viteアプリからは参照しません）

採点画面ではカテゴリー・セグメント・選手の切り替え、ジャンプ編集、GOE入力、PCS調整を行えます。ジャンプは回転数と種類を選ぶと即時反映され、コンボの連続追加、個別ジャンプ削除、予定構成へのリセット、2つ目のジャンプへのEu入力に対応します。PCS初期値はシニアが各項目8.50、ジュニアが各項目7.50です。統計タブは平均GOEや順位分布を表示するモックで、実データへの接続はありません。`gpf_entries_sample.json`はフロントエンドおよびシード処理では使用せず、エントリーはフルデータを参照します。

選手一覧の「体験用」カテゴリでは、6名の架空選手によるFS採点を試せます。実大会の48演技とは別ファイルで管理し、架空データとして画面にも表示します。

採点確定時にFirebaseが設定されている場合は、匿名認証後に採点ログと集計用合計値をFirestoreへ同時に保存します。Firebase未設定時はローカルモックで動作し、採点ログは保存されません。Firestore集計はCloud Functionsを使わないクライアント書き込み方式です。ゲーム用途の集計であり、公式採点の検証や不正防止を保証するものではありません。ISUおよび大会公式とは無関係のファン向けアプリです。

## Firebase Spark 設定

1. Firebase ConsoleでAuthenticationの匿名ログインを有効にし、Cloud Firestoreデータベースを作成します。
2. `.env.example` を `.env.local` にコピーし、Firebase Webアプリの設定値を入力します。

   ```sh
   cp .env.example .env.local
   ```

   `.env.local` はGit管理対象外です。値が未設定の場合はモックプロバイダーが使用されます。
3. 初回はFirebase CLIでFirestoreルールをデプロイします。

   ```sh
   firebase deploy --only firestore:rules --project figureskating-judge-app
   ```

### GitHub Actions Secrets

リポジトリの **Settings → Secrets and variables → Actions** に以下を登録してください。

- `FIREBASE_SERVICE_ACCOUNT`: `figureskating-judge-app` のHostingとFirestoreルールをデプロイできるサービスアカウントJSON
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

`main` へのpushではLint・テスト・ビルド後にHostingとFirestoreルールをデプロイします。`main` 向けの同一リポジトリ内PRでは7日間有効なHosting Previewを作成し、PRにURLをコメントします。フォークからのPRではサービスアカウントシークレットを利用しないため、Previewデプロイはスキップされます。
