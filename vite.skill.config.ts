// スキルに入れる検証プログラム（skill/newblock.ts）を、Node で動く1つのファイルにまとめる。
// three と yaml とパーツのデータも中に入れ、node_modules なしで動くようにする。
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    ssr: 'skill/newblock.ts',
    outDir: 'dist-skill/newblock-design/scripts',
    emptyOutDir: true,
    target: 'node18',
    minify: true,
    rollupOptions: { output: { entryFileNames: 'newblock.mjs', format: 'es' } },
  },
  publicDir: false,
  ssr: { noExternal: true },
})
