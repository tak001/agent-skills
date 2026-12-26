# db-design-er

SQL の CREATE TABLE 文または Prisma スキーマから、ブラウザで操作できる ER 図と全列を載せた SVG を生成します。変更前のスキーマも渡すと、新しい表や変更した列を既存の表と一緒に確認できます。データベースへの接続やマイグレーションの実行は不要です。

## エージェントに依頼する

[導入手順](../../README.md#導入)に従って、このフォルダを scripts ごと配置します。生成には Node.js 22 以上と npm が必要です。初回の依存パッケージ取得にはネットワークを使います。

> /db-design-er MySQL の schema.sql を使って ER 図を作って。外部キーをたどって各表の関係を説明して。

> /db-design-er before.prisma と after.prisma を比較して設計レビュー用の ER 図を作って。既存の表も含めて、削除列と新しい関連を説明して。まだ設計案なので DB には適用しないで。

Git 上の変更を比較する場合は、基準と対象のブランチ名、各スキーマのパスを指定します。未コミットの変更を含める場合はその旨も伝えてください。

## コマンドだけで試す

この README のあるディレクトリで、以下のブロックを順番に同じシェルで実行します。例は bash と zsh に対応します。作業用の一時ディレクトリにスクリプトをコピーするので、元のファイルは変わりません。

```sh
work=$(mktemp -d) &&
cp -R scripts "$work/" &&
cd "$work" &&
npm ci --prefix scripts --ignore-scripts --no-audit --no-fund &&
node --test scripts/generate.test.mjs
```

### SQL で試す

上の準備を終えたら、次の例を実行します。Prisma のプロジェクトや DB サーバーは不要です。

```sh
cat > library.sql <<'SQL'
CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title VARCHAR(120) NOT NULL
);
CREATE TABLE chapters (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books(id)
);
SQL
cat > library.json <<'JSON'
{
  "title": "蔵書と章",
  "sources": [{
    "name": "library",
    "dialect": "postgresql",
    "schema": "library.sql"
  }]
}
JSON
node scripts/generate.mjs library.json sql-out
printf '%s\n' "$PWD/sql-out/index.html"
```

HTML と `sql-out/library.svg` に2表と1本の外部キーが表示されます。差分を見るには、変更前の表定義も用意して同じ入力に `"base": "before.sql"` を追加します。

- `.sql` は PostgreSQL（既定）、MySQL、SQLite の基本的な CREATE TABLE 文に対応します。各時点の全表を1ファイルに含め、表名はスキーマ修飾なしで大文字小文字を揃えてください。
- 主キー、単一列の一意性、NULL 可否、明示した外部キーを表示します。主キーは必須として扱います。複合キーの一意性は関連の多重度にも使います。
- ALTER TABLE、CREATE INDEX、CREATE VIEW、データ投入文を含むダンプは直接読めません。型の詳細や方言固有の制約は省略される場合があります。SQL は解析するだけで実行しません。
- ORM のモデルや設計メモから作る場合は、エージェントに「図示用の CREATE TABLE 文に整理して、仮定を注記して」と依頼できます。

### Prisma で試す

蔵書に副題を追加し、各書籍に複数の章を関連付ける例です。

```sh
cat > before.prisma <<'PRISMA'
model Book {
  id Int @id
  title String
}
PRISMA
cat > after.prisma <<'PRISMA'
model Book {
  id Int @id
  title String
  subtitle String?
  chapters Chapter[]
}
model Chapter {
  id Int @id
  bookId Int
  book Book @relation(fields: [bookId], references: [id])
}
PRISMA
cat > config.json <<'JSON'
{
  "title": "蔵書の設計案",
  "sources": [{
    "name": "library",
    "base": "before.prisma",
    "schema": "after.prisma",
    "changes": {
      "Book": {"description": "副題は任意入力"}
    }
  }]
}
JSON
node scripts/generate.mjs config.json out
printf '%s\n' "$PWD/out/index.html"
```

成功すると `library 2 tables 0 views 1 FK` と表示されます。最後に表示されたファイルをブラウザで開いてください。出力先に同名ファイルがあると上書きされるため、別の比較には新しいディレクトリを使います。

## 図の見方

- Prisma の例の **out/index.html** で Book を選ぶと、関連する Chapter と参照関係が強調されます。副題は橙色、追加した表は緑色です。型の末尾の `?` は NULL を許可する列を表します。
- 初期表示では変更のない表を主要キー中心に絞ります。「全カラムを表示」で全列に切り替えられます。削除した表や列はサイドバーで確認します。
- **out/library.svg** は全列を含む静止図です。複数の入力を指定すると、HTML ではタブが分かれ、SVG は入力ごとに生成されます。

## 設定ファイル

`sources` は表示順に並べた配列です。各要素に次の項目を指定します。

| 項目 | 内容 |
| --- | --- |
| name | 必須。タブ名と SVG のファイル名に使用。大文字小文字を区別せず一意にする |
| schema | 必須。変更後のスキーマ。相対パスの基準は設定ファイルの場所 |
| dialect | SQL の方言。postgresql、mysql、sqlite から選択。base にも適用 |
| base | 変更前のスキーマ。省略すると単一時点の図になる |
| ref / note | 比較対象の版や補足説明 |
| changes | 物理テーブル名ごとの注記。列名にもマッピング後の物理名を使う |
| links | 表示名をキー、HTTPS のリンク先を値とするオブジェクト |

注記には説明文の `description`、追加強調する列の配列 `columns`、索引の説明の配列 `indexes`（紫）、Prisma ビューの参照元の配列 `from`（点線）を指定できます。基準がない場合は `added: true` で新規表を示せます。[SKILL.md](SKILL.md) に設定例があります。

## 比較の範囲とエラー対処

- 入力ごとに単一ファイルのスキーマを使います。物理名は英字かアンダースコアで始まる半角英数字とアンダースコアに対応します。無視指定を含む場合は図示用のコピーを用意してください。
- 表と列の増減、表示型、NULL 可否、PK・FK・UQ の表示を比較します。改名は削除と追加になります。既定値、複合制約、索引、参照先だけの変更は DDL と照合し、必要に応じて注記します。
- 実線はスキーマで参照列を明示した関連です。実 DB に制約が存在することは保証しません。暗黙の中間表は自動生成しません。
- `Unknown table` や `Unknown column` が出たら、変更後のスキーマの `@@map` や `@map` と注記を照合します。`Invalid view dependency` は注記の対象がビューか、参照元が同じ入力内にあるかを確認します。

生成した HTML はオフラインで閲覧できます。表示を絞っても全列、注記、リンクがファイルに含まれます。共有前に公開範囲を確認し、接続情報や実データは入力しないでください。

### カラムごとの利用箇所

テーブル詳細の「カラムの説明・API・メソッドを表示」で、用途、必要な理由、参照・更新経路を確認できます。設定例は SKILL.md の columnNotes を参照してください。callSites に経路を1件ずつ記入します。旧設定で省略すると警告が出て、利用箇所は未確認と表示されます。
