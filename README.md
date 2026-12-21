# Agent Skills

図解、コードの理解、設計レビュー、事実確認、意思決定に使える、日本語のエージェントスキル集です。

| スキルと使い方 | こんなときに | 実行環境 |
| --- | --- | --- |
| [sora-ame-kasa](skills/sora-ame-kasa/) | 調査結果を、結論・事実・解釈・行動に整理したい | Markdown のみ |
| [db-design-er](skills/db-design-er/) | SQL DDL や Prisma スキーマの変更前後を比較し、関連テーブルを図で確認したい | Node.js 22 以上、npm |
| [explain-with-figures](skills/explain-with-figures/) | 課題から次の行動までを1枚の HTML で説明したい | ブラウザ |
| [code-walkthrough](skills/code-walkthrough/) | コードの呼び出し順を図と抜粋で追いたい | ソースの閲覧環境 |
| [skeptic](skills/skeptic/) | 独立した担当に結論への反証を試みてほしい | サブエージェント |
| [fact-check](skills/fact-check/) | 主張ごとに一次情報と照合したい | 追加検証には Codex CLI と反証担当 |
| [llm-debate](skills/llm-debate/) | 3モデルに相互レビューさせて判断材料を集めたい | Python 3.9 以上と3種の CLI |

## 導入

Git が使える環境で次を実行します。

```sh
git clone https://github.com/tak001/agent-skills.git
cd agent-skills
```

利用するエージェントのスキル検索先に、必要なディレクトリを丸ごとコピーします。Claude Code で全7件を個人用に導入する例です。既存の同名ディレクトリはスキップします。

```sh
mkdir -p "$HOME/.claude/skills"
for skill in sora-ame-kasa db-design-er explain-with-figures code-walkthrough skeptic fact-check llm-debate; do
  dest="$HOME/.claude/skills/$skill"
  if [ ! -e "$dest" ]; then cp -R "skills/$skill" "$dest"; fi
done
```

専用の反証担当を登録する場合は [skeptic の導入手順](skills/skeptic/#導入) も参照してください。fact-check と llm-debate の外部 CLI を使う前に、各 README で共有範囲と利用条件を確認してください。

プロジェクト単位で管理する場合は、そのプロジェクトの `.claude/skills/` に配置します。新しいセッションで各 README の依頼例を試してください。コピーしたスキルは自動更新されません。更新時は取得元で `git pull --ff-only` を実行し、差分を確認してからコピー先を差し替えます。削除時は対象のスキルディレクトリだけを検索先から外します。

## 共有する前に

スキルのサンプルは架空のものです。実際の調査ログ、スキーマ、生成した図は手元の作業ディレクトリで管理してください。図にはテーブル名や設計上の注記も含まれます。
