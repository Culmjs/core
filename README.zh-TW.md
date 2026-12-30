<h1 align="center">
  <a href="https://culm.dev"><img src="docs/media/culm.gif" alt="Culm。為 AI 代理而生。" width="100%"></a>
</h1>

<p align="center">
  <strong>由 AI 代理建構網站的 JavaScript 框架。</strong><br>
  一個網站就是一份 JSON 文件。Culm 會檢查每一次修改，並編譯出靜態 HTML 與 CSS。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@culmjs/core"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/core/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT 授權" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
  <img alt="Node.js 22.18 或更新版本" src="https://img.shields.io/badge/node-%E2%89%A522.18-FF9400?labelColor=262626">
</p>

<p align="center">
  <a href="https://culm.dev"><b>官方網站</b></a> ·
  <a href="https://docs.culm.dev"><b>文件</b></a> ·
  <a href="https://culm.dev/examples"><b>範例</b></a> ·
  <a href="#benchmarks"><b>效能評測</b></a> ·
  <a href="CONTRIBUTING.md"><b>參與貢獻</b></a>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a>
</p>

<br>

<img src="docs/media/mcp-session.gif" alt="左側是一份需求說明，以及 AI 代理對 Culm 的呼叫：先是 describe，接著是五次 write，每次都會回傳修訂編號與檢查結果。右側的網站隨著每次寫入逐步成形，從空白頁面變成一家建築事務所的網站。" width="100%">

<p align="center"><sub>一段加速播放的實際錄影：對 Culm MCP 伺服器的真實呼叫，以及由此產生的網站。</sub></p>

## 快速開始

Culm 需要 Node.js 22.18 或更新版本。這些套件目前是測試版（beta）。

```sh
npx culmjs init my-site
cd my-site
npm install
npm run dev
```

現在你有了一個空白的單頁網站，存檔後會自動重新載入。接下來讓 AI 代理來建構它：把[**一段提示詞**](https://culm.dev/start)複製到任何程式開發代理中，或自行[連接 MCP 伺服器](#connect-an-agent)。

| 指令            | 用途                                         |
| --------------- | -------------------------------------------- |
| `npm run dev`   | 預覽網站，存檔後自動重新載入                 |
| `npm run check` | 驗證每個頁面，並在 Chrome 中量測             |
| `npm run build` | 將網站寫入 `dist/`，可部署到任何靜態託管服務 |

其他指令請用 `npx --no culm <command>` 執行：如果網站尚未安裝相依套件，`--no` 會阻止 npx 從 npm 安裝一個名為 `culm` 的套件。

## 運作方式

```mermaid
flowchart LR
  A["AI 代理"] -- "透過 MCP 送出修改" --> B["Culm 檢查"]
  B -- "拒絕，並說明原因" --> A
  B -- "整批儲存" --> C["一份 JSON 文件"]
  C --> D["編譯器"]
  D --> E["靜態 HTML 與 CSS"]
```

AI 代理從不撰寫框架程式碼，它以資料的形式送出修改：

```json write
{
  "baseRevision": 0,
  "page": "home",
  "ops": [
    {
      "op": "insert",
      "node": {
        "kind": "button",
        "id": "visit",
        "label": "Plan a visit",
        "link": { "page": "/visit" }
      }
    }
  ]
}
```

Culm 的回覆清楚到 AI 代理可以直接據此行動：

> "visit": It links to "/visit", and the site has no such page that is on, so it is drawn as a link that goes nowhere.
>
> （意思是：`visit` 指向 `/visit`，但網站沒有啟用這樣的頁面，所以它會顯示為一個沒有去處的連結。）

## 為什麼選擇 Culm

- **是資料，不是程式碼。** 網站是一份有版本的 JSON 文件：頁面、共用的頁首與頁尾、可重複使用的元件以及外觀。違反規則的修改會被拒絕並說明原因，而且不會寫入任何內容。
- **靜態輸出。** 編譯器輸出 HTML 與 CSS。頁面不需要框架執行階段，也不需要水合（hydration）。下文評測中的四個靜態網站，腳本大小的中位數為 581 B。
- **為 MCP 打造。** `culm mcp` 將網站提供給任何 [MCP](https://docs.culm.dev/mcp-server) 用戶端：`describe`、`write`、`find`、`measure`、`render` 與 `build`。每次 `write` 最多接受 32 個依序執行的修改。
- **在真實瀏覽器中檢查。** `culm check` 會在 Chrome 中以桌面與手機寬度載入每個頁面，在別人看到之前就回報版面問題。
- **內建動態效果與圖形。** 進場動畫、捲動軌道、固定元素與拆分文字都是[經過檢查的欄位](docs/motion.md)，[圖表與形狀](docs/shapes.md)也是。
- **AI 代理也能讀。** 只需一項設定，每個頁面都會有一份對應的 [Markdown 版本](https://docs.culm.dev/reading)，網站也會有一份 `llms.txt`。
- **其餘功能由你決定是否開啟。** [即時資料](https://docs.culm.dev/live-data)、[孤島（islands）](https://docs.culm.dev/islands)、[套件](https://docs.culm.dev/packages)以及[供瀏覽器代理使用的宣告式工具](https://docs.culm.dev/actions)預設為關閉。每項功能的文件都寫明了限制，依賴它之前請先閱讀。

## 用 Culm 打造的網站

<table>
  <tr>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/nightline-rail/"><img src="https://culm.dev/assets/examples/nightline-rail-640.webp" alt="Nightline 的首頁畫面"></a><br>
      <strong><a href="https://culmjs.github.io/examples/nightline-rail/">Nightline</a></strong><br>
      一家臥鋪列車公司，從時刻表到車票
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/khaneh-yazd/"><img src="https://culm.dev/assets/examples/khaneh-yazd-640.webp" alt="Khaneh 的首頁畫面"></a><br>
      <strong><a href="https://culmjs.github.io/examples/khaneh-yazd/">Khaneh</a></strong><br>
      一家庭院旅館，波斯文與英文雙語
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/undertow-studio/"><img src="https://culm.dev/assets/examples/undertow-studio-640.webp" alt="Undertow 的首頁畫面"></a><br>
      <strong><a href="https://culmjs.github.io/examples/undertow-studio/">Undertow</a></strong><br>
      聲光裝置藝術，搭配三個著色器
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/strata-supply/"><img src="https://culm.dev/assets/examples/strata-supply-640.webp" alt="Strata Supply 的首頁畫面"></a><br>
      <strong><a href="https://culmjs.github.io/examples/strata-supply/">Strata Supply</a></strong><br>
      一家居家用品商店，共 18 個頁面
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/halyard-ops/"><img src="https://culm.dev/assets/examples/halyard-ops-640.webp" alt="Halyard 的首頁畫面"></a><br>
      <strong><a href="https://culmjs.github.io/examples/halyard-ops/">Halyard</a></strong><br>
      一個貨運營運主控台
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/saltmarsh-weekly/"><img src="https://culm.dev/assets/examples/saltmarsh-weekly-640.webp" alt="Saltmarsh Weekly 的首頁畫面"></a><br>
      <strong><a href="https://culmjs.github.io/examples/saltmarsh-weekly/">Saltmarsh Weekly</a></strong><br>
      一本關於海岸的週刊
    </td>
  </tr>
</table>

[**查看全部 64 個範例**](https://culm.dev/examples)：網站、附有 AI 代理工具的網站，以及互動介面（surface）。其中 56 個可線上瀏覽，[全部原始碼](https://github.com/Culmjs/examples)皆已公開。範例中的公司皆為虛構。

<a id="connect-an-agent"></a>

## 連接 AI 代理

最快的方式是使用 [culm.dev/start 上的提示詞](https://culm.dev/start)。若要自行設定，請在你的代理主程式中新增一個 stdio MCP 伺服器：

| 設定     | 值                              |
| -------- | ------------------------------- |
| 指令     | `<site>/node_modules/.bin/culm` |
| 參數     | `["mcp"]`                       |
| 工作目錄 | `culm.json` 所在的資料夾        |

[MCP 參考文件](docs/mcp.md)介紹了各項工具、`write` 操作與範例，以及 `culm mcp --full` 提供的完整編輯 API。

<a id="how-it-compares"></a>

<a id="benchmarks"></a>

## 效能評測

2026 年 11 月 26 日，我們用同樣的四份需求說明，分別以 Culm 以及 Astro 7.4.13 加一般 CSS 各建構了一次，也就是每個框架四個網站。AI 代理是 Codex CLI 中低推理強度的 `gpt-6.1-terra`。兩個框架都通過了所有功能檢查。

| 各四個網站，2026 年 11 月 26 日     |     Culm |    Astro |
| ----------------------------------- | -------: | -------: |
| AI 代理建構時間，中位數             |  68.29 s | 119.80 s |
| 輸入 token，四個網站合計            |  483,591 |  612,624 |
| 每個網站的成本，平均值，計入快取    |  $0.0353 |  $0.0524 |
| 頁面腳本大小，中位數                |    581 B |      0 B |
| 行動裝置 LCP，中位數，CPU 降速 4 倍 | 214.0 ms | 426.0 ms |

這些是針對簡短需求的實驗室結果，並不是框架排名。在對另一組網站（同樣四份需求，每個框架八個網站）的視覺盲評中，滿分 20 分，Culm 得 17.875 分，Astro 得 19.375 分；Astro 贏了六組，兩組平手，Culm 一組未贏。2026 年 12 月 5 日，我們用較新版本的 Culm 重新建構了 Culm 的網站，AI 代理工作階段時間中位數為 52.1 秒，而先前是 68.29 秒。[culm.dev](https://culm.dev/compare) 將[那次結果](docs/comparison/stage-10d-astro-rerun.md)與上面的 Astro 數據並列呈現，Astro 的數據沒有重新量測。查看[全部量測數據、螢幕截圖與方法](docs/comparison/README.md)，其中也包括在捲動動態效果方面與 Astro 加 GSAP 的比較。

<details>
<summary><strong>Culm 與 Astro、GrapesJS、Puck、A2UI 及 json-render 的比較</strong></summary>

<br>

各專案提供的能力，依據我們在 2026 年 12 月對其公開文件的閱讀。● 原生：專案的核心能力。◐ 部分支援，或需要透過整合或自行開發達成。– 不是主要能力。這裡比較的是架構，不是效能。Culm 的[孤島](https://docs.culm.dev/islands)在瀏覽器中繪製，並覆蓋靜態後備內容，其模組不會在建構時算繪。

| 能力                       | Culm | Astro | GrapesJS | Puck | A2UI | json-render |
| -------------------------- | :--: | :---: | :------: | :--: | :--: | :---------: |
| 靜態網站編譯               |  ●   |   ●   |    ●     |  ◐   |  –   |      ◐      |
| 結構化文件撰寫             |  ●   |   ◐   |    ●     |  ●   |  ●   |      ●      |
| 經過檢查的 AI 代理編輯操作 |  ●   |   ◐   |    ◐     |  ◐   |  ◐   |      ◐      |
| 瀏覽器版面評估             |  ●   |   ◐   |    ◐     |  ◐   |  –   |      –      |
| 原生動態效果引擎           |  ●   |   ◐   |    ◐     |  ◐   |  –   |      ◐      |
| 選擇性水合                 |  ◐   |   ●   |    ◐     |  ◐   |  –   |      –      |
| 視覺化拖放編輯器           |  –   |   ◐   |    ●     |  ●   |  ◐   |      ◐      |
| 生成式 UI                  |  ●¹  |   ◐   |    ◐     |  ◐   |  ●   |      ●      |
| 跨平台原生 UI              |  –   |   –   |    –     |  –   |  ●   |      ●      |
| 設計生態系                 |  ◐   |   ●   |    ●     |  ●   |  ●   |      ●      |
| 第三方擴充機制             |  ●   |   ●   |    ●     |  ●   |  ●   |      ●      |

¹ 實驗性：[`@culmjs/surface`](packages/surface)。

</details>

## 套件

| 套件                                  | 說明                                                                                         | 狀態 |
| ------------------------------------- | -------------------------------------------------------------------------------------------- | ---- |
| [`@culmjs/core`](packages/core)       | 網站文件、驗證、經過檢查的操作以及靜態編譯器。沒有執行階段相依套件。                         | Beta |
| [`@culmjs/tools`](packages/tools)     | `culm` 指令：`init`、`dev`、`check`、`build`、`add`、`mcp`。也包含資料夾儲存與 Chrome 檢查。 | Beta |
| [`culmjs`](packages/culmjs)           | `culm` 指令的簡短名稱，讓 `npx culmjs init my-site` 就能建立網站。它本身不含程式碼。         | Beta |
| [`@culmjs/webmcp`](packages/webmcp)   | 將頁面宣告的工具提供給瀏覽器內建的 AI 代理。僅在 Chromium 中驗證過。                         | 實驗 |
| [`@culmjs/surface`](packages/surface) | 在你自己產品頁面的某個區域內繪製一份單頁 Culm 文件，並透過經過檢查的操作來修改它。           | 實驗 |

## 文件

- **從這裡開始：**[Culm 是什麼](https://docs.culm.dev/overview)、[資料夾網站](https://docs.culm.dev/folder)與[命令列工具](https://docs.culm.dev/cli)。
- **撰寫網站：**[網站的檔案](docs/folder-sites.md)、[節點一覽](docs/nodes.md)、[狀態與分頁標籤](docs/states.md)、[清單與資料列](docs/lists.md)、[動態效果](docs/motion.md)、[圖表與形狀](docs/shapes.md)以及[表單](docs/forms.md)。
- **深入了解：**[外掛](docs/plug-ins.md)、[互動介面（surface）](https://docs.culm.dev/surfaces)、[生成式 UI](https://docs.culm.dev/generative-ui)，以及[閱讀](https://docs.culm.dev/reading)，即 `llms.txt` 與每個頁面的 Markdown 版本。
- **了解限制：** 建構出的頁面僅在 Chromium 中測試過，[瀏覽器](docs/overview.md#browsers)一節列出了頁面所依賴的功能。[網站政策](https://docs.culm.dev/policy)限制頁面載入與傳送的內容，但不限制連結的去向；在 GitHub Pages 上，它只是一個 `<meta>` 標籤。

文件網站與連結的文件目前只有英文。[`Culmjs/docs`](https://github.com/Culmjs/docs) 存放文件網站的原始碼。[一項瀏覽器測試](packages/tools/__browser__/cuj6.spec.ts)會在真實瀏覽器中執行一個範例應用程式，涵蓋即時資料、登入、孤島與套件。

## 參與貢獻

Culm 是由 [Mehdi Yazdani](https://github.com/yazdanimehdi) 開發的測試版專案，來自真實網站的回饋最有幫助。想寫程式碼，可以從 [good first issue](https://github.com/Culmjs/core/labels/good%20first%20issue) 開始。你可以[回報錯誤，或告訴我們測試版的使用體驗](https://github.com/Culmjs/core/issues/new/choose)；若要參與開發 Culm 本身或試用尚未發布的變更，請閱讀 [CONTRIBUTING.md](CONTRIBUTING.md)。所有參與者都應遵守[行為準則](CODE_OF_CONDUCT.md)。安全漏洞請依照 [SECURITY.md](SECURITY.md) 的說明私下回報。

## 授權

[MIT](LICENSE)，內建圖示另附[第三方聲明](THIRD_PARTY_NOTICES)。[品牌素材](docs/brand)有各自的[使用規則](docs/brand/BRAND-RULES.txt)。

---

本文譯自英文版 [README](README.md)。如有出入，以英文版為準。歡迎提交改善譯文的 pull request。
