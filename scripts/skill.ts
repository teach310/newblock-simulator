// MCP サーバーで配るスキルを dist-skill/newblock-design/ に作る。
// 元の文面は .claude/skills/newblock-design/SKILL.md の1つだけ。「## 道具」の節だけを skill/tools-mcp.md に差し替える。
// 検証プログラム（scripts/newblock.mjs）は vite.skill.config.ts のビルドが同じフォルダに先に出しておく。
// Worker（worker/index.ts）が読み込めるよう、スキルのファイルを文字列にした dist-skill/files.ts も作る。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const source = readFileSync('.claude/skills/newblock-design/SKILL.md', 'utf8')
const tools = readFileSync('skill/tools-mcp.md', 'utf8')

const start = source.indexOf('## 道具\n')
const end = source.indexOf('\n## ', start + 1)
if (start < 0 || end < 0) throw new Error('SKILL.md に「## 道具」の節が見つからない')

mkdirSync('dist-skill/newblock-design', { recursive: true })
const skill = `${source.slice(0, start)}${tools}${source.slice(end)}`
writeFileSync('dist-skill/newblock-design/SKILL.md', skill)

const files = {
  'newblock-design/SKILL.md': skill,
  'newblock-design/scripts/newblock.mjs': readFileSync('dist-skill/newblock-design/scripts/newblock.mjs', 'utf8'),
}
writeFileSync('dist-skill/files.ts', `// scripts/skill.ts が生成する。手で直さない。\nexport const skillFiles: Record<string, string> = ${JSON.stringify(files)}\n`)
console.log('dist-skill/ にスキルを生成')
