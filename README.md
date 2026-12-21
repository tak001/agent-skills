# Agent Skills

調査結果の説明とデータベース設計のレビューに使える、日本語のエージェントスキル集です。

| スキルと使い方 | こんなときに | 実行環境 |
| --- | --- | --- |
| [sora-ame-kasa](skills/sora-ame-kasa/) | 調査結果を、結論・事実・解釈・行動に整理したい | Markdown のみ |
| [db-design-er](skills/db-design-er/) | SQL DDL や Prisma スキーマの変更前後を比較し、関連テーブルを図で確認したい | Node.js 22 以上、npm |

## 導入

Git が使える環境で次を実行します。

```sh
git clone https://github.com/tak001/agent-skills.git
cd agent-skills
```

利用するエージェントのスキル検索先に、必要なディレクトリを丸ごとコピーします。Claude Code で両方を個人用に導入する例です。既存の同名ディレクトリはスキップします。

```sh
mkdir -p "$HOME/.claude/skills"
for skill in sora-ame-kasa db-design-er; do
  dest="$HOME/.claude/skills/$skill"
  if [ ! -e "$dest" ]; then cp -R "skills/$skill" "$dest"; fi
done
```

プロジェクト単位で管理する場合は、そのプロジェクトの `.claude/skills/` に配置します。新しいセッションで各 README の依頼例を試してください。コピーしたスキルは自動更新されません。更新時は取得元で `git pull --ff-only` を実行し、差分を確認してからコピー先を差し替えます。削除時は対象のスキルディレクトリだけを検索先から外します。

## 共有する前に

スキルのサンプルは架空のものです。実際の調査ログ、スキーマ、生成した図は手元の作業ディレクトリで管理してください。図にはテーブル名や設計上の注記も含まれます。
