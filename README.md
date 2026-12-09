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

- `src/data/gpf_entries_full.json`: 8区分のSP/FS、計48エントリーと大会スケジュール
- `src/data/sov_master.json`: 要素の基礎点・GOE係数マスター
- `src/types/competition.ts`: 大会・エントリー・予定要素の型
- `src/types/scoring.ts`: SOV・採点データの型
- `src/lib/scoringEngine.ts`: SOV参照、要素別GOE、TES/PCS/TSSの計算
- `src/lib/elementParser.ts`: 要素コード解析、ジャンプ編集、スピンVマーク
- `src/hooks/useAggregatedStats.ts`: 約5分ごとの更新時刻を表示する統計モック。プロバイダーを差し替えて将来の集計APIに接続できます
- `backup_mock.html`: 移行前の単体HTMLモック（Viteアプリからは参照しません）

採点画面ではカテゴリー・セグメント・選手の切り替え、ジャンプ編集、GOE入力、PCS調整を行えます。ジャンプは回転数と種類を選ぶと即時反映され、コンボの連続追加、個別ジャンプ削除、予定構成へのリセット、2つ目のジャンプへのEu入力に対応します。PCS初期値はシニアが各項目8.50、ジュニアが各項目7.50です。統計タブは平均GOEや順位分布を表示するモックで、実データへの接続はありません。`gpf_entries_sample.json`はフロントエンドおよびシード処理では使用せず、エントリーはフルデータを参照します。

採点結果のサーバー保存、ユーザー間の実際の統計集計、Firestore/BigQuery連携は未実装です。ISUおよび大会公式とは無関係のモックであり、公式の採点結果として使用できません。
