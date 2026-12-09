# SF Cyber Space Viewer

Vite + Three.js（ES Modules / JavaScript）で構築した、ブラウザ上で動作する「SFサイバー空間ビューア」のプロトタイプです。深夜の近未来サイバー都市を見下ろす浮遊展望デッキ空間の中で、ネオン発光表現・多層ホログラム・`.glb` モデルのドラッグ＆ドロップ配置を楽しめます。

- **公開デモ（GitHub Pages）:** https://neon-1220.github.io/sf-cyber-viewer/
- **リポジトリ:** https://github.com/Neon-1220/sf-cyber-viewer

---

## 主な機能

- **サイバー空間ビジュアル:**
  - 深い藍〜黒の夜空スカイドームと `InstancedMesh` による遠景サイバー都市シルエット
  - カスタム GLSL シェーダーによるアンチエイリアス付きネオングリッド床とスキャンパルス
  - 浮遊するデータパーティクルと空間フォグ（`FogExp2`）
- **浮遊展望デッキ＆ホログラム:**
  - 中央の八角形浮遊プラットフォームと、多層に回転するワイヤーフレーム／発光ホログラムリング
  - フレネル効果・上昇スキャンラインを備えた光の柱
- **Bloom ポストプロセス:**
  - `EffectComposer` + `UnrealBloomPass` + `OutputPass` + `ACESFilmicToneMapping` により、画面全体が白飛びしない上品なネオン発光を実現
- **`.glb` モデル ドラッグ＆ドロップ配置:**
  - ブラウザ画面へ `.glb` ファイルをドラッグ＆ドロップすると、`GLTFLoader` で読み込み、バウンディングボックスを自動計算して適切なサイズに正規化・中央デッキ上へ接地配置（アニメーション含む）
- **リアルタイム操作パネル（`lil-gui`）:**
  - ネオンカラー／Bloom 強度／リング回転速度／フォグの濃さをリアルタイムに変更可能（折りたたみ対応）
- **視点操作＆WebXR対応:**
  - `OrbitControls` による滑らかな回転・ズーム・平行移動
  - `XRButton` による WebXR 起動ボタン組み込み（非対応ブラウザでもエラーなく通常動作）

---

## 操作方法

- **左ドラッグ:** カメラの回転
- **右ドラッグ / Shift + ドラッグ:** 平行移動
- **マウスホイール:** ズームイン／アウト
- **`.glb` ファイルのドラッグ＆ドロップ:** 空間中央のデッキ上に 3D モデルを自動配置
- **右上 `CYBER DECK CONTROLS`:** 色・発光・回転速度・フォグの調整（タイトルクリックで折りたたみ）

---

## ローカルでの実行手順

```bash
# 依存パッケージのインストール
npm install

# 開発サーバーの起動
npm run dev

# 本番ビルド（出力先: dist/）
npm run build
```

---

## フォルダ構成

```text
sf-cyber-viewer/
├── .github/workflows/
│   └── deploy.yml          # GitHub Pages 自動デプロイワークフロー
├── public/
│   └── models/
│       └── README.md       # .glb モデル配置案内
├── src/
│   ├── controls/
│   │   └── xrSetup.js      # OrbitControls + WebXR ボタン設定
│   ├── scene/
│   │   ├── environment.js  # 夜空・遠景都市・グリッド床・フォグ・ライト・パーティクル
│   │   ├── holograms.js    # 浮遊展望デッキ・多層ホログラムリング・光の柱
│   │   └── modelLoader.js  # .glb D&D 読込＆自動正規化配置
│   ├── main.js             # エントリーポイント・Bloom・lil-gui・描画ループ
│   └── style.css           # フルスクリーン Canvas・半透明 SF 風 HUD
├── index.html
├── package.json
└── vite.config.js
```
