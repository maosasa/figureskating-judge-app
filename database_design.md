# フィギュアスケート採点体験Webアプリ データベース＆統計基盤設計書

## 1. アーキテクチャ概要（低コスト・高スパイク耐性構成）

本システムは、GCPのサーバーレスサービスを組み合わせ、**「採点書き込みのスパイク耐性」**と**「統計表示の低コスト運用」**を両立する。

1. **アプリ運用DB（Cloud Firestore）**：
   * 大会・選手・予定構成マスターの配信、およびユーザーの採点結果（`scores`）の保存。
   * 集計済み統計データ（`stats_summary`）の高速配信。
2. **データ分析基盤（BigQuery）**：
   * Firebase Extension（*Stream Firestore to BigQuery*）により、`scores` の新規登録データを自動連携。
3. **定期集計バッチ（Cloud Scheduler ＋ BigQuery Scheduled Queries ＋ Cloud Functions/Run）**：
   * **5分間隔**で BigQuery 上のデータを集計し、結果を Firestore の `stats_summary` コレクション（または Cloud Storage の静的JSON）へ書き戻す。
   * ユーザーは統計ページ閲覧時に BigQuery を直接叩かず、この集計済みキャッシュを読み取るため、**アクセスが集中してもBigQueryのクエリ課金が発生しない**。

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
* コンビネーション／シークエンスの種類、FSの6ジャンプ要素・繰り返し等はアプリ側で検証する。プログラム制限に関する警告は自動で要素を削除せず、利用者に表示する。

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

### 2.5 `stats_summary`（5分間隔バッチ集計結果キャッシュ）
別ページ（統計ページ）で表示するための集計済みデータ。1演技＝1ドキュメントで保存し、統計ページ閲覧時の読み取りを **1 Read** に抑える。

| フィールド名 | 型 | 必須 | 説明・例 |
| :--- | :--- | :---: | :--- |
| `id` | string | ○ | `{comp_id}_{entry_id}`（例: `gpf_2026_men_fs_01`） |
| `comp_id` | string | ○ | 大会ID |
| `entry_id` | string | ○ | 演技ID |
| `sample_count` | number | ○ | 有効投票数（外れ値除外後の人数） |
| `avg_total_score` | number | ○ | みんなの平均総合得点 |
| `avg_tes` | number | ○ | みんなの平均技術点 |
| `avg_pcs` | map | ○ | `{ "co": 8.82, "pr": 9.10, "ss": 8.85, "total": 89.15 }` |
| `element_stats` | array\<map\> | ○ | 要素ごとの統計配列 |
| `updated_at` | timestamp | ○ | 最終集計日時（5分ごとに更新） |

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

### 3.1 テーブル構成
1. **`dataset.scores_raw_changelog`**
   * Firebase Extension によって Firestore の `scores` コレクションから自動ストリーミングされる生ログテーブル。
2. **`dataset.v_valid_scores`（ビュー）**
   * 同一 `user_id` かつ同一 `entry_id` からの複数回送信を「最新の1件のみ有効」に重複排除するビュー。
   * 明らかなスパム（全要素 `-5` かつ PCS全項目 `0.25` など）を除外するフィルタを組み込む。

### 3.2 5分間隔バッチ集計フロー
* **トリガー**：Cloud Scheduler（`*/5 * * * *` で5分ごとに起動 ※大会開催期間中のみ有効化しコスト削減）
* **処理内容（Cloud Functions / Cloud Run Job）**：
  1. 直近5分以内に新規投票があった `entry_id` のみを対象に BigQuery へ集計クエリを発行。
  2. 集計結果（平均点、要素ごとのコード投票割合、GOEヒストグラム）を整形。
  3. Firestore の `stats_summary/{comp_id}_{entry_id}` を上書き更新。

---

## 4. ジャンプ編集UIのデータモデル仕様（連続ジャンプ・Eu対応）

ユーザーが予定ジャンプを変更する際のデータ整合性を保つため、以下の制約ルールを定義する。

1. **選択可能なパラメータ**：
   * **回転数（Rotations）**：`0`（抜け・無効）, `1`, `2`, `3`, `4`, `5`
   * **ジャンプ種類（Type）**：`T`, `S`, `Lo`, `F`, `Lz`, `A`。オイラーは回転数なしの `Eu`。
2. **連続ジャンプの入力ルール**：
   * 最大3本のリストジャンプを連結し、必要な場合はその間に `Eu` を1つ挿入する（コード文字列は最大4パーツ）。
   * `Eu` は2つのリストジャンプの間に置き、SOV値は0。SPでは使用不可、FSでは全体で1回まで。
   * 回転数0は単独・無得点のジャンプ入力。
   * FSのコンビネーション／シークエンスは種別を明示し、シークエンスでは2本目または3本目にアクセル系ジャンプを含める。
3. **要素コードの自動生成ロジック**：
   * 有効なジャンプを `+` で連結する（例：`[ {3, "F"}, {Eu}, {3, "S"}, {2, "A"} ]` → `"3F+Eu+3S+2A"`）。
   * 後半ボーナス（`x`）フラグが `true` の場合は、表示および計算時に基礎点を `1.1倍` する。

---

## 5. Firebase Sparkプラン案（0円構成・未実装）

> この章はFirebase Sparkプランでの公開・採点データ収集に向けた構成案です。既存のBigQuery・定期集計案とは別案であり、現在のアプリにはバックエンド、Firestore保存、匿名認証は実装されていません。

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