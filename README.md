# 小小 · Xiaoxiao

个人主页（GitHub Pages 静态站点），主视觉倒悬晴空 + 前景飘云与透明星象水晶球交互入口，点击水晶球即可进入 **小小复盘** A股量化复盘终端。

## 目录说明

- `index.html` / `styles.css` / `app.js`：个人主页主视觉与交互逻辑
- `assets/`：主页背景、透明水晶球、标题字与云朵贴图素材
- `Quantitative_Trading/`：**小小复盘** 完整工程（静态网页在 `Quantitative_Trading/material/web/index.html`）
  - `L0_通用交易规则.md`：通用底座与主线集群识别规则
  - `L1_拔神操作逻辑.md`：拔神（测试）操作逻辑
  - `L2_小小操作逻辑.md`：**小小 `v1.0.00` 定版**操作逻辑
- `serve_profile.mjs`：本地预览与一键刷新服务（仅本地使用，GitHub Pages 直接以静态快照模式运行）

## 部署到 GitHub Pages

1. 将本目录推送到你的 GitHub 仓库（如 `<username>.github.io` 或任意仓库）。
2. 打开仓库 **Settings → Pages**：
   - **Source**：`Deploy from a branch`
   - **Branch**：`main` / `/ (root)`
3. 保存后等待约 1–2 分钟即可通过 `https://<username>.github.io/` 访问。

> 提示：GitHub Pages 为纯静态托管，线上浏览时会直接加载仓库内最新的 `dashboard_data.js` 复盘快照；需要更新最新行情快照时，在本地运行 `node Quantitative_Trading/material/engine/update_data.mjs` 后重新推送即可。
