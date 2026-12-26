---
name: db-design-er
description: >-
  /db-design-er で SQL DDL（PostgreSQL・MySQL・SQLite）、Prisma、または設計メモに基づく DB 設計案や migration のレビュー用に、既存テーブル全体と変更点を同時に読める対話式 ER 図を生成・更新する。
  複数サービスの ER 図、変更カラムの色分け、外部キーやビューの参照関係をたどれる HTML を求められたときに使う。
  DB への変更適用や、API 影響範囲の一覧だけを求める場合には使わない。
---

# DB 設計レビュー用 ER 図

## 入力を揃える

1. 対象サービスごとに設計の基準と対象の Git ref を確認する。積み上げ PR では必要な先行差分を含む ref を選ぶ。各 ref のスキーマを `git show <ref>:<path>` で作業用ディレクトリへ取り出す。未コミット変更が対象なら作業ツリーを使う。
2. 設計段階なら既存スキーマの**コピー**に提案を反映し、図に「設計案」と明記する。未確定の型や制約を確定扱いしない。実 DB 接続、データ取得、migration 実行は不要。入力はスキーマと DDL に限り、個人情報や接続情報を注記に含めない。
3. migration の Up と照合し、式・部分索引、ビュー参照、業務上の意図を補う。サービス間 RPC は注記に書き、外部キーとして描かない。

## 入力形式を選ぶ

- SQL は各時点の表定義を一つの `.sql` にまとめ、sources の各要素に `dialect`（postgresql、mysql、sqlite）を指定する。CREATE TABLE 内に PK・UNIQUE・NOT NULL・FOREIGN KEY を記述する。参照先の表と列も含め、表名にスキーマ名は付けない。SQL は実行しない。
- ALTER TABLE を並べた履歴、ORM のモデル、設計メモしかない場合は、そこから確認できる各時点の構造を作業用の CREATE TABLE 文に整理する。元資料は変更しない。型・制約の不明点や図示用の仮定を note と回答に明記する。参照関係を列名だけから推測して追加しない。基準が分からなければ base を省く。
- Prisma は従来どおり単一の .prisma を使う。比較する前後は同じ形式に揃える。複数の sources で異なる形式を併用できる。

## 設定する

作業用ディレクトリに config.json を作る。sources はタブ順。schema と base は設定ファイルからの相対パス。name は出力にも使う一意な英数字・ハイフン・アンダースコアの名前。changes は物理名で指定する。

```json
{
  "title": "図書管理　ER図",
  "sources": [{
    "name": "library",
    "schema": "after.prisma",
    "base": "before.prisma",
    "ref": "設計案 v2",
    "note": "蔵書を分類します。",
    "changes": {
      "books": {
        "description": "検索用の索引を追加",
        "indexes": ["books_lower_name · lower(name)"],
        "columns": ["name"],
        "columnNotes": {
          "name": {"usage": "書名検索の条件と結果の表示に使う。", "why": "蔵書番号が分からない利用者も書名から探せるようにする。"}
        }
      },
      "book_summary": {"from": ["books"], "description": "冊数の集計ビュー"}
    }
  }]
}
```

- base があればテーブルと列の増減、表示型・NULL 可否・PK/FK/UQ 表示の差を比較する。削除はサイドバーに示す。改名は削除と追加になる。base なしで新規を示す場合は該当表に `"added": true` を設定する。
- columns は自動検出できない差分の追加強調用。デフォルト値、複合一意制約、参照先だけの変更などは DDL から補足する。indexes は表示用の文字列配列、from はビューが参照する同一スキーマ内の表・ビュー名。任意で各 source に links を指定できる。キーは PR 番号などの表示名、値は確認した HTTPS URL。
- 物理識別子は英字かアンダースコアで始まる半角英数字とアンダースコアに限る。Prisma 入力では明示的な relation を描く。暗黙の中間表や Prisma にない DB オブジェクトは自動取得しない。実際の FK がない relation や未表現の表がある場合は差異を明示し、全体を網羅したと報告しない。

## 新規カラムの説明

- 既存図の更新では差し替え前に index.html の script#diagram-data を JSON として読み、db 内の同じサービス・同じ表の changes[表名].columnNotes を下書きにする。前回から追加された列だけでなく、この要件の基準版との差分を対象にする。

- 新設表の全物理列と既存表に追加した列は、changes の表ごとに columnNotes を設定する。物理列名をキーに、usage に誰がいつ保存し何に使うか、why にその値がないと何が判別できないかを書く。型・列名の言い換えで済ませない。複合キー、時点、NULL と 0 の違い、関連から復元可能かも該当列で説明する。
- migration と書き込み・参照処理を突き合わせ、改名時や用途変更時は前回の説明を再検証する。根拠がない場合は推測で埋めず未確認とし、確認先・担当・再確認期限を記録する。Missing column note の警告が残る図は暫定版と明示する。base なしでの追加列には明示して説明を書く。
- 表を開くたびに説明が初期状態で非表示になり、チェックを入れると対象列の直下で用途と理由を読めること、表示を切り替えても列と型が残ること、変更のない表には無関係な説明が出ないことを確認する。

## 生成と検証

Node.js 22 以上と npm を使う。SKILL_DIR はこの SKILL.md があるディレクトリ。CONFIG と OUT に設定ファイルと新しい出力先の絶対パスを設定する。既存資料の更新時も一旦別の場所で検証する。

```sh
WORK=$(mktemp -d)
cp "$SKILL_DIR"/scripts/{package.json,package-lock.json,generate.mjs,sql.mjs,template.html,generate.test.mjs} "$WORK/"
npm ci --prefix "$WORK" --ignore-scripts --no-audit --no-fund &&
node --test "$WORK/generate.test.mjs" &&
node "$WORK/generate.mjs" "$CONFIG" "$OUT"
```

bash または zsh の例。別の環境でも scripts 内の6ファイルを一時ディレクトリにコピーして同じ npm と node コマンドを使える。初回は npm レジストリへの接続が必要。成果物の閲覧にはネットワークも開発環境も不要。

- 各サービスの表・ビュー・FK 数を原本と突き合わせる。変更対象の全列、既存表の主要キー、緑の新規表、橙の変更列、紫の索引、点線のビュー参照を確認する。
- index.html をブラウザで開き、タブ、表選択と関連強調、詳細、全カラム切替、拡大縮小、全体表示を確認する。未検証の操作は明記する。
- index.html と各サービスの全列 SVG を渡し、対象 ref と未反映の差分を伝える。設計資料の更新依頼なら確認後に対象ファイルだけを差し替える。

- 要件ごとに出力先を分け、別案件の資料や共通トップには自動追記しない。図の更新時には比較元と対象の ref を再確認する。
- 既存ビューに参照元の注記だけを追加した場合、DDL に差分がないビューが変更扱いになっていないか確認する。誤表示があれば作業用コピーで参照線を維持し、変更一覧と変更色から除外する。
