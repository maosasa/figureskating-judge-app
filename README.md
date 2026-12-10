# SKATE JUDGE LIVE!

2026年のグランプリファイナルを題材にした、非公式のフィギュアスケート採点シミュレーターです。Firebase Hostingで公開し、Firebase Authentication（匿名認証）とCloud Firestoreに接続して、採点結果の保存と集計を行います。

本アプリおよび表示される採点・統計はファン向けの体験であり、ISUまたは大会公式の採点・記録ではありません。公式結果の取得や検証には使用しません。

## 主な機能

- 4つの実大会カテゴリ（JUNIOR MEN、JUNIOR WOMEN、MEN、WOMEN）のSP/FS、計48演技を収録
- 架空選手6名のFSを収録した操作体験用のOPENカテゴリ
- ジャンプ・コンビネーション等の編集、回転不足・エッジコール、GOE、PCS、減点の即時計算
- 採点確定時に匿名認証を行い、UIDとプログラム単位で採点明細をFirestoreと端末内へ保存
- 採点済みプログラムを選ぶと前回の内容を復元し、変更がなければ再閲覧、変更時は上書き再送信
- StSq・スピンのレベル要件チェックとレベル直接指定
- 結果画面でFirestoreの投票数と平均スコアを表示
- Firebase設定がないローカル環境ではモック統計を表示し、採点明細は同じブラウザーの端末内ストレージに保存

Firestoreの個別採点記録は公開読み取りできず、認証ユーザーは自分のプログラム別記録のみ再取得・更新できます。集計値は読み取り可能で、初回送信では投票数を加算し、再送信ではスコア差分のみを反映します。集計はCloud Functionsではなくクライアントから書き込む方式です。Firestoreルールで更新を対応する個人記録に紐付けますが、不正防止や集計値の完全性を保証するものではありません。

## 開発

Node.js 22を推奨します。

```sh
npm ci
npm run dev
```

ローカルでFirebaseへ接続する場合は、`.env.example`を`.env.local`にコピーし、Firebase Webアプリの設定値を入力してください。

```sh
cp .env.example .env.local
```

Firebase環境変数が未設定の場合はモック統計に切り替わり、採点明細は`local`プロファイルとして端末内に保存されます。Firebaseが設定されている状態で接続や読み込みに失敗した場合はエラーを表示し、モックデータには切り替えません。.env.localやサービスアカウント情報はGitへ登録しないでください。

```sh
npm run lint
npm test
npm run build
```

## Firebaseと本番デプロイ

本番のFirebaseプロジェクトは`figureskating-judge-app`です。`main`ブランチへのpushでGitHub ActionsがLint・テスト・ビルドを実行し、Firebase Hostingへデプロイした後、Firestoreルールをデプロイします。PRではチェック後、同一リポジトリ内からのPRに限り、7日間有効なHosting Previewを作成します。フォークからのPRではPreviewデプロイを行いません。

GitHub Actionsの **Settings → Secrets and variables → Actions** に以下を設定します。

- `FIREBASE_SERVICE_ACCOUNT`: HostingおよびFirestoreルールのデプロイ権限を持つサービスアカウントJSON
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

ローカルで初めてFirestoreルールを反映する場合は、Firebase CLIで実行します。

```sh
firebase deploy --only firestore:rules --project figureskating-judge-app
```

## データと実装

- `src/data/gpf_entries_full.json`: 実大会のエントリーとスケジュール
- `src/data/demo_open_entries.json`: 架空選手によるOPENカテゴリの体験データ
- `src/data/sov_master.json`: 要素の基礎点・GOE係数マスター
- `src/lib/scoringEngine.ts`: 要素点、TES、PCS、プログラムスコアの計算
- `src/utils/sov.ts`: ジャンプの回転不足・エッジコール別基礎点とGOE幅
- `src/utils/levelCalculator.ts`: StSq・スピンのレベル要件からレベルと基礎点を算出
- `src/components/LevelChecklistDrawer.tsx`: 要素ごとのレベル要件チェックドロワー
- `src/lib/firebase.ts`: Firebase初期化と匿名認証
- `src/lib/scoreRepository.ts`: 採点明細の保存・復元、差分集計更新とFirestore集計値の取得
- `src/hooks/useAggregatedStats.ts`: Firestoreまたはローカルモック統計の取得
- `src/lib/elementParser.ts`: 要素コード解析とジャンプ編集
- `src/types/competition.ts`、`src/types/scoring.ts`: 共通ドメイン型
- `backup_mock.html`: 移行前の単体HTMLモック（Viteアプリでは使用しません）

大会マスターとSOVマスターは`src/data/masterData.ts`経由で読み込み、実行時に検証します。採点ルールの詳細は[`scoring_logic_spec.md`](./scoring_logic_spec.md)を参照してください。
