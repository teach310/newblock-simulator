// 公開サイトの Worker。/mcp だけを MCP サーバーとして答え、それ以外は静的サイト（dist）を返す。
// MCP サーバーはスキル（newblock-design、newblock-photo）を配るだけで、計算はしない。検証はスキルに入れたプログラムを AI が自分の環境で動かす。
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { memorySkillFiles, SkillsExtension } from '@modelcontextprotocol/server/ext/skills'
import { skillFiles } from '../dist-skill/files'

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
}

// スキルの一覧（ファイルの digest など）は、Worker が起動したときに1回だけ作り、リクエストごとのサーバーに付ける。
const skills = SkillsExtension.load(memorySkillFiles(skillFiles))

const mcp = createMcpHandler(async () => {
  const server = new McpServer({ name: 'newblock-simulator', version: '1.0.0' })
  ;(await skills).attach(server)
  return server
})

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === '/mcp') return mcp.fetch(request)
    return env.ASSETS.fetch(request)
  },
}
