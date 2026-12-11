# フィギュアスケート採点体験Webアプリ データ・統計設計書

## 1. 現行アーキテクチャ概要

本アプリの現行構成は、Reactクライアント、Firebase Authentication（匿名認証）、Cloud Firestoreである。採点明細は `scores` にユーザーごと・演技ごとに保存し、`stats_summary` はクライアントからトランザクションで差分更新する。BigQuery、Cloud Scheduler、Cloud Functions/Runによる集計は現行構成に含まれない。

1. **アプリ運用DB（Cloud Firestore）**：
   * 大会・選手・予定構成マスターの配信、およびユーザーの採点結果（`scores`）の保存。
   * 集計済み統計データ（`stats_summary`）の高速配信。
2. **統計の更新**：
   * スコア確定時にクライアントがスコア明細と `stats_summary` を同一Firestoreトランザクションで更新する。
   * 同一匿名ユーザー・同一演技の再確定は最新スコアへの置き換えとし、集計値には新旧スコアの差分だけを反映する。投票数は増やさない。

---

## 2. Cloud Firestore コレクション設計

### 2.1 `competitions`（大会マスター）
トップ画面の大会一覧を表示するためのコレクション。

| フィールド名 | 型 | 必須 | 説明・例 |
| :--- | :--- | :---: | :--- |
| `id` | string | ○ | ドキュメントID（例: `gpf_2026`） |
| `title` | string | ○ | 大会名（例: `2026/2027 グランプリファイナル`） |
| `season` | string | ○ | シーズン（例: `2026-2027`） |
| `is_active` | boolean | ○ | 公開中フラグ |
| `created_at` | timestamp | ○ | 作成日時 |

---

### 2.2 `competitions/{compId}/entries`（出場選手・プログラム・予定構成）
1ドキュメント＝1演技（SPまたはFS）とし、採点画面の初期表示を **1 Read** で完結させる。

| フィールド名 | 型 | 必須 | 説明・例 |
| :--- | :--- | :---: | :--- |
| `id` | string | ○ | ドキュメントID（例: `men_fs_01`） |
| `category` | string | ○ | 実大会は `JUNIOR_MEN`, `JUNIOR_WOMEN`, `MEN`, `WOMEN`。体験専用の `OPEN` は架空データのみ |
| `segment` | string | ○ | `SP`, `FS` |
| `skater_name` | string | ○ | 実大会は事実情報、体験用OPENは架空名 |
| `country` | string | ○ | 3文字国コード（例: `JPN`, `USA`）。体験用OPENでは `TST` |
| `starting_order` | number | ○ | 滑走順 |
| `pcs_factor` | number | ○ | PCS係数（例: 男子FS `3.33`, 女子FS `2.67`） |
| `planned_elements` | array\<map\> | ○ | 予定要素リスト（2026–2027シングル: SP 7、シニアFS 11、ジュニアFS 10要素。FSのジャンプ要素は6。シニア／ジュニアFSともChSqとChSpを含む） |
| `official_result` | map | - | 試合終了後に運営が入力する公式結果（任意・比較用） |

**`planned_elements` 要素オブジェクトの構造：**
連続ジャンプ（最大3連続）を柔軟に編集できるよう、ジャンプ要素は内部に `jumps` 配列を持つ構造とする。

```json
{
  "order": 1,
  "category": "JUMP",
  "default_code": "4Lz+3T",
  "is_second_half": false,
  "jumps": [
    { "rotations": 4, "type": "Lz" },
    { "rotations": 3, "type": "T" }
  ]
}
```
※ スピン・ステップ等の非ジャンプ要素の場合：
```json
{
  "order": 5,
  "category": "SPIN",
  "default_code": "CCoSp4",
  "is_second_half": false,
  "jumps": []
}
```

現在の実大会マスターは48演技を維持する。採点画面の操作体験用に、架空選手6名のFS演技を `src/data/demo_open_entries.json` に分離している。`OPEN` は実大会カテゴリではなく、公式データ・結果と混同しない。

---

### 2.3 `sov_master`（基礎点・GOE係数マスター）
ISUの Scale of Values（SOV）を格納する。アプリ起動時に全件取得してクライアント側（ブラウザメモリ／LocalStorage）にキャッシュし、通信コストを削減する。

| フィールド名 | 型 | 必須 | 説明・例 |
| :--- | :--- | :---: | :--- |
| `id` | string | ○ | 単体要素コード（例: `4Lz`, `3A`, `Eu`, `5T`, `ChSp1`, `CCoSp4`, `StSq4`） |
| `category` | string | ○ | `JUMP`, `SPIN`, `STEP`, `CHOREO` |
| `base_value` | number | ○ | 基礎点（例: `11.50`） |
| `goe_factor` | number | ○ | GOE 1段階あたりの増減値（原則 `base_value * 0.1`） |

※ `Eu` は非リストジャンプで、2026–2027 SOVではBV/GOE係数ともに0。`ChSp1` は固定BV 3.50、GOE係数0.50。5回転のSOV行は `5T`, `5S`, `5Lo`, `5F`, `5Lz`。SOV原本と適用日を [`docs/isu/2026-2027/README.md`](./docs/isu/2026-2027/README.md) に記録する。

※ 連続ジャンプの基礎点計算ルール：
* コンビネーションとシークエンスはリストジャンプの基礎点を合算し、シークエンスにも減額を適用しない。`Eu` は間の記号として扱い、ジャンプ本数にも基礎点にも加算しない。
* コンビネーション／シークエンスの種類やFSの構成条件は参照情報として扱う。アプリは構成違反の警告・ブロック・自動修正を行わず、入力された要素の基礎点を計算する。

---

### 2.4 `scores`（ユーザー採点結果ログ）
ユーザーが「採点完了」を押した際に書き込まれるデータ。不特定多数の同時書き込みに耐えるため、フラットなトップレベルコレクションとする。

| フィールド名 | 型 | 必須 | 説明・例 |
| :--- | :--- | :---: | :--- |
| `id` | string | ○ | 自動生成ID |
| `user_id` | string | ○ | Firebase Anonymous Auth の UID（同一端末からの多重投票制御に利用） |
| `comp_id` | string | ○ | 大会ID（例: `gpf_2026`） |
| `entry_id` | string | ○ | 演技ID（例: `men_fs_01`） |
| `elements` | array\<map\> | ○ | ユーザーが確定した各要素の採点詳細 |
| `pcs` | map | ○ | `{ "co": 8.75, "pr": 9.00, "ss": 8.75 }` |
| `deductions` | number | ○ | 減点量（例：`1.0`。TSS計算時に減算） |
| `total_tes` | number | ○ | 技術点合計 |
| `total_pcs` | number | ○ | 演技構成点合計（係数適用後） |
| `total_segment_score` | number | ○ | 総合得点 |
| `created_at` | timestamp | ○ | 送信日時 |

**`elements` 内のオブジェクト構造：**
```json
{
  "order": 1,
  "planned_code": "4Lz+3T",
  "actual_code": "4Lz+2T",
  "jump_element_kind": "COMBINATION",
  "is_modified": true,
  "is_second_half": false,
  "base_value": 12.80,
  "goe_grade": 1,
  "goe_value": 1.15,
  "element_score": 13.95
}
```

---

### 2.5 `stats_summary`（演技ごとの差分集計）
1演技につき1ドキュメントを置く。確定済みスコアを集計対象とし、自分のスコアも含める。同一匿名ユーザー・同一演技の複数回確定は最新1件だけが集計に残る。極端な値を含め、スパム・外れ値の除外は行わない。投票数が少ない場合も平均を表示し、投票数を併記する。

| フィールド名 | 型 | 必須 | 説明・例 |
| :--- | :--- | :---: | :--- |
| `id` | string | ○ | `{comp_id}_{entry_id}`（例: `gpf_2026_men_fs_01`） |
| `comp_id` | string | ○ | 大会ID |
| `entry_id` | string | ○ | 演技ID |
| `sampleCount` | number | ○ | 確定済みスコア数（同一ユーザー・同一演技は1件） |
| `totalSum` | number | ○ | 総合得点の合計 |
| `tesSum` | number | ○ | TESの合計 |
| `pcsSum` | number | ○ | PCS合計の合計 |
| `updatedAt` | timestamp | ○ | 最終更新日時 |
| `lastScoreId` | string | ○ | 最後に反映したスコア文書ID |

画面では合計値を `sampleCount` で割り、平均総合得点・平均TES・平均PCS合計を小数第2位まで表示する。PCSコンポーネント（CO・PR・SS）ごとの平均は集計・表示しない。

**統計表示の段階**

- 第1段階：平均総合得点、平均TES、平均PCS合計、投票数。
- 第2段階：要素別コード分布、GOEヒストグラム。個人ごとの最新スコアを基に集計し、構成違反の有無で除外しない。
- 順位分布は、全選手のスコアが揃わないと意味を持たないため保留する。

同一スコアの再編集・再確定を複数回行っても、集計には最新スコア1件分だけが残ることをテストで確認する。新旧スコアの差分を合計値に反映し、`sampleCount` は再確定で増加させない。

### 2.6 採点結果画像

採点済み演技の結果画面から「画像で保存」できるPNGを生成する。生成はブラウザー内で行い、採点データを画像生成のために外部サーバーへ送信しない。端末・ブラウザーが共有に対応する場合は共有でき、対応しない場合はダウンロードできるようにする。

画像は白背景・黒文字を基調とした読みやすいプロトコル風の表を目指す。大会名、SP/FS、選手名、各要素のコード・GOE評価・基礎点・要素得点、TES、PCS合計、減点（ある場合）、総合得点を含める。利用者の名前と日付などの個人情報は含めない。GOE等の最終的な見せ方は、結果画面と生成画像を確認して決定する。

**`element_stats` 内のオブジェクト構造：**
```json
{
  "order": 1,
  "planned_code": "4Lz+3T",
  "most_voted_code": "4Lz+2T",
  "code_distribution": [
    { "code": "4Lz+2T", "ratio": 0.78 },
    { "code": "4Lz+3T", "ratio": 0.15 },
    { "code": "4Lz", "ratio": 0.07 }
  ],
  "avg_goe_grade": 1.42,
  "goe_histogram": {
    "-5": 2, "-4": 1, "-3": 5, "-2": 10, "-1": 15,
    "0": 40, "1": 120, "2": 180, "3": 60, "4": 15, "5": 5
  }
}
```

---

## 3. BigQuery 分析テーブル＆集計バッチ設計

### 3.1 将来案（現行未使用）

以下のBigQuery連携は将来の分析案であり、現在のアプリの集計方式ではない。
1. **`dataset.scores_raw_changelog`**
   * Firebase Extension によって Firestore の `scores` コレクションから自動ストリーミングされる生ログテーブル。
2. **`dataset.v_valid_scores`（ビュー）**
   * 同一 `user_id` かつ同一 `entry_id` からの複数回送信を「最新の1件のみ有効」に重複排除するビュー。
   * 将来BigQueryを導入する場合も、お遊びの採点体験としてスパム・外れ値除外は行わず、確定済みスコアを集計する。同一ユーザー・同一演技は最新1件を使う。

### 3.2 5分間隔バッチ集計フロー
* **トリガー（将来案）**：Cloud Scheduler（例：5分ごと）
* **処理内容（Cloud Functions / Cloud Run Job）**：
  1. 直近5分以内に新規投票があった `entry_id` のみを対象に BigQuery へ集計クエリを発行。
  2. 集計結果（平均点、要素ごとのコード投票割合、GOEヒストグラム）を整形。
  3. Firestore の `stats_summary/{comp_id}_{entry_id}` を上書き更新。

---

## 4. ジャンプ編集UIのデータモデル仕様（連続ジャンプ・Eu対応）

ジャンプ入力は点数を試すための編集補助として提供する。公式ルールに沿わない構成を選べないようにはせず、任意の組み合わせで採点できる。

1. **選択可能なパラメータ**：
   * **回転数（Rotations）**：`0`（抜け・無効）, `1`, `2`, `3`, `4`, `5`
   * **ジャンプ種類（Type）**：`T`, `S`, `Lo`, `F`, `Lz`, `A`。オイラーは回転数なしの `Eu`。
2. **連続ジャンプの入力ルール**：
   * 最大3本のリストジャンプを連結し、必要な場合はその間に `Eu` を1つ挿入する（コード文字列は最大4パーツ）。
   * `Eu` のSOV値は0。置き場所・使用回数による入力・確定制限は設けない。
   * 回転数0は単独・無得点のジャンプ入力。
   * FSのコンビネーション／シークエンスの種別は入力できるが、構成内容の検証で採点・確定を止めない。
   * Eu以外のジャンプの次はTまたはLo系を推奨する入力補助を表示する。推奨以外も選択・保存でき、基礎点は各構成ジャンプの値を合算する。
3. **要素コードの自動生成ロジック**：
   * 有効なジャンプを `+` で連結する（例：`[ {3, "F"}, {Eu}, {3, "S"}, {2, "A"} ]` → `"3F+Eu+3S+2A"`）。
   * 後半ボーナス（`x`）フラグが `true` の場合は、表示および計算時に基礎点を `1.1倍` する。

---

## 5. 旧Firebase Sparkプラン案（現行仕様ではない）

> 以下は初期検討時の案であり、現行実装・本書の第1〜4章に優先しない。現在はFirestore保存と匿名認証を実装済みで、採点明細は同一ユーザー・同一演技で更新し、統計はクライアント差分更新する。ここにある追記専用ログ設計や多重投票方針は採用しない。

### フィギュアスケート採点体験Webアプリ デプロイ・データ収集構成書（Firebase Sparkプラン / 0円構成）

#### 1. 構成概要（サーバーレス・完全無料構成）
クレジットカード登録不要の **Firebase Spark プラン（完全無料枠）** のみを使用し、Webアプリの公開と全ユーザーの採点データ収集・リアルタイム平均点表示を実現する。

| 役割 | 使用サービス | 用途・無料枠の目安 |
| :--- | :--- | :--- |
| **フロントエンド配信** | Firebase Hosting | Vite ビルド成果物（`dist/`）の公開（保存 10GB / 転送 10GB・月） |
| **データ保存・統計配信** | Cloud Firestore | 採点ログの保存とリアルタイム統計の配信（読取 5万回/日・書込 2万回/日） |
| **スパム対策・認証** | Firebase Authentication | 会員登録なしの自動匿名認証（`signInAnonymously` / 月5万MAUまで無料） |

---

#### 2. データ設計・リアルタイム集計の仕組み（バッチ処理不要）
Cloud Functions や BigQuery などの定期集計バッチを使わず、ユーザーが「採点を確定」した瞬間に Firestore の `writeBatch` で **2コレクションへ同時書き込み** を行う。

##### 2.1 `scores/{scoreId}`（1件ごとの採点明細ログ）
後から詳細な統計分析や CSV エクスポートを行うための生ログ。追記のみ許可し、クライアントからの読み取り・編集・削除は禁止する。

```json
{
  "entryId": "men_fs_01",
  "category": "MEN",
  "segment": "FS",
  "total": 205.40,
  "tes": 112.40,
  "pcs": 93.00,
  "deductions": 0.00,
  "elements": [
    {
      "order": 1,
      "code": "4F",
      "plannedCode": "4F",
      "goeGrade": 3,
      "isSecondHalf": false,
      "isNv": false,
      "isFall": false,
      "score": 14.30
    }
  ],
  "uid": "anonymous_user_uid",
  "createdAt": "SERVER_TIMESTAMP"
}
```
