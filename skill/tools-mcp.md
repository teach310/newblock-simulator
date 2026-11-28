## 道具

`scripts/newblock.mjs`（このスキルの付属ファイル。Node 18 以降で動く。ネットにはつながない）。
パーツのデータも中に入っているので、このファイル1つを作業環境に置けば使える。
`scripts/newblock.mjs` をリソースとして読むと、中身が文字列で返ってくる。
返ってきた文字列をそのまま作業環境の `scripts/newblock.mjs` に保存してから動かす（JSON のまま保存しない）。

```sh
node scripts/newblock.mjs spec               # 形式とパーツ一覧を表示
node scripts/newblock.mjs check model.yaml   # 検証結果と、回して見られる URL を表示
```

`check` の最後に出る URL を開くと、作品を 3D で回して見られる。
この環境では作品の画像を撮れないので、形の確認は検証結果のパーツの範囲で行い、
最後に URL を依頼者に渡して、ブラウザで見てもらう。下の手順で `views` や `render` とあるところは、そう読み替える。
