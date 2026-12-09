# ISU Figure Skating Sources — 2026–2027

このディレクトリは、2026–2027シーズンのシングル競技ルールを確認するための資料置き場です。ISUの原本PDFは利用条件を確認したうえでこのディレクトリに保存してください。原本ファイルは `.gitignore` によりGit管理対象外です。

## 公式出典

| 資料 | 公式URL | 適用・施行日の記録 |
|---|---|---|
| ISU Figure Skating Rules（規則資料の入口） | <https://www.isu.org/figure-skating/rules/> | 2026–2027シーズンの確認用。各規則文書に記載された発効日を優先 |
| Figure Skating Communications（シーズン通信一覧） | <https://www.isu.org/inside-isu/isu-communications/communications/figure-skating-communications/> | Communicationごとに異なる。対象文書の表紙・本文で確認 |
| ISU Communications（全競技の通信一覧） | <https://www.isu.org/inside-isu/isu-communications/communications/> | Communicationごとに異なる。対象文書の表紙・本文で確認 |
| ISU Figure Skating（競技情報・規則への入口） | <https://www.isu.org/figure-skating/> | 2026–2027シーズン資料の案内先。個別文書の発効日を確認 |

## シーズン日付について

- 対象シーズン: **2026年7月1日〜2027年6月30日**
- 2026年7月1日はシーズンの開始日であり、すべてのISU文書が一律に同日に施行されることを意味しません。
- 規則・Communication・Technical Panel Handbook・Scale of Values（SOV）の個別の適用日は、各原本に明記された日付を記録してください。訂正・後続Communicationがある場合は、後発資料を優先してください。

## 確認した原本

下記PDFはローカル参照用に配置されていますが、原本の再配布を避けるためGit管理対象外です。

| 原本ファイル | 文書・発行情報 | 適用日／範囲 |
|---|---|---|
| `2786-SinglesPairs-SOV-2026-27-updated-26-05-08-1778227839-8725.pdf` | Communication 2786, Single & Pair Skating Scale of Values。2026年5月8日更新 | 因子は2026年7月1日から有効 |
| `2788-SP-Levels-and-GOE-2026-April-23-FINAL-1777993961-0366.pdf` | Communication 2788, Levels of Difficulty and Guidelines for marking GOE and Program Components。2026年5月5日発行。Communication 2701を置換 | 2026–2027シーズン |
| `TP-HandbookSingles-26-27-15-July-2026-1784641784-3364.pdf` | Technical Panel Handbook — Single Skating。2026年7月15日版 | 2026–2027シーズン |
| `TP-HandbookPair-Skating-26-27-15-July-2026-1784641785-2875.pdf` | Technical Panel Handbook — Pair Skating。2026年7月15日版 | 参照用に保管。本アプリのシングル採点ロジックの対象外 |

確認した主要事項: シングルFSのジャンプ6要素・アクセル要件、コンビネーション／シークエンス数と構成、Euの無価値・回数・配置、FSのChSqとChSp、ジュニアFSでStSqを含めないこと、シーズンSOV値。実装範囲と未自動化項目は [`scoring_logic_spec.md`](../../../scoring_logic_spec.md) に記録します。

原本のルールを日本語で整理した要約は [`rules-summary-ja.md`](./rules-summary-ja.md) を参照してください。原本との間で確認が必要な点や、現行実装との不整合も同ファイルに明記しています。

## 原本を追加するとき

1. ISU公式サイトから対象シーズンの原本を取得し、利用条件を確認します。
2. ISUのCommunication番号と資料名が分かるファイル名で保存します（PDFはGit管理対象外）。
3. このREADMEに、文書番号、発行日、適用開始日、公式出典URLを追記します。
4. 訂正版・差し替え版があれば旧版と区別し、どの版を採点ロジックに採用するか記録します。

確認日: 2026-12-09
