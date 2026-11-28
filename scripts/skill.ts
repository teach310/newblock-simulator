// MCP サーバーで配るスキルを dist-skill/ に作る。
// スキルは .claude/skills/ の newblock-design（ゼロから作る）と newblock-photo（写真から再現する）の2つ。
// 各スキルの SKILL.md は「## 道具」の節だけを skill/tools-mcp.md に差し替える。
// 共通のファイルは両方のスキルに同じものを入れる（ローカルでは newblock-photo から newblock-design へのリンク）。
// - 検証プログラム（scripts/newblock.mjs）: vite.skill.config.ts のビルドが dist-skill/newblock-design/scripts/ に先に出しておく
// - 手本の設計データ（examples/）: models/ から写す
// - 共通の手引き（references/）: .claude/skills/newblock-design/references/ から写す
// Worker（worker/index.ts）が読み込めるよう、スキルのファイルを文字列にした dist-skill/files.ts も作る。
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const SKILLS = ['newblock-design', 'newblock-photo']
// スキルに手本として入れる作品（models/ の名前）。SKILL.md の「作品らしく見せるコツ」と合わせる。
const EXAMPLES = ['fire-engine', 'rabbit']
const REFERENCES = '.claude/skills/newblock-design/references'

const tools = readFileSync('skill/tools-mcp.md', 'utf8')
const shared: Record<string, string> = {
  'scripts/newblock.mjs': readFileSync('dist-skill/newblock-design/scripts/newblock.mjs', 'utf8'),
}
for (const name of EXAMPLES) shared[`examples/${name}.yaml`] = readFileSync(`models/${name}.yaml`, 'utf8')
for (const name of readdirSync(REFERENCES)) shared[`references/${name}`] = readFileSync(`${REFERENCES}/${name}`, 'utf8')

const files: Record<string, string> = {}
for (const skillName of SKILLS) {
  const source = readFileSync(`.claude/skills/${skillName}/SKILL.md`, 'utf8')
  const start = source.indexOf('## 道具\n')
  const end = source.indexOf('\n## ', start + 1)
  if (start < 0 || end < 0) throw new Error(`${skillName} の SKILL.md に「## 道具」の節が見つからない`)
  const skill = `${source.slice(0, start)}${tools}${source.slice(end)}`
  for (const [path, text] of Object.entries({ 'SKILL.md': skill, ...shared })) {
    const out = `dist-skill/${skillName}/${path}`
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, text)
    files[`${skillName}/${path}`] = text
  }
}
writeFileSync('dist-skill/files.ts', `// scripts/skill.ts が生成する。手で直さない。\nexport const skillFiles: Record<string, string> = ${JSON.stringify(files)}\n`)
console.log('dist-skill/ にスキルを生成')
