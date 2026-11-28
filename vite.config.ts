// 公開サイトのビルド設定。
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        // three.js と yaml は別のファイルにする。アプリを直して公開し直しても、こちらは名前が変わらず
        // ブラウザに残ったものが使われるので、2回目からは読み込む量が減る。
        manualChunks: (id) => (id.includes('node_modules/three/') ? 'three' : id.includes('node_modules/yaml/') ? 'yaml' : undefined),
      },
    },
    // three.js は1つで 500kB を超えるが、分けようがないので警告の基準を上げる。
    chunkSizeWarningLimit: 700,
  },
})
