<h1 align="center">
  <a href="https://culm.dev"><img src="docs/media/culm.gif" alt="Culm。为智能体而生。" width="100%"></a>
</h1>

<p align="center">
  <strong>由智能体构建网站的 JavaScript 框架。</strong><br>
  一个网站就是一份 JSON 文档。Culm 检查每一次修改，并编译出静态 HTML 和 CSS。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@culmjs/core"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/core/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
  <img alt="Node.js 22.18 或更高版本" src="https://img.shields.io/badge/node-%E2%89%A522.18-FF9400?labelColor=262626">
</p>

<p align="center">
  <a href="https://culm.dev"><b>官网</b></a> ·
  <a href="https://docs.culm.dev"><b>文档</b></a> ·
  <a href="https://culm.dev/examples"><b>示例</b></a> ·
  <a href="#benchmarks"><b>基准测试</b></a> ·
  <a href="CONTRIBUTING.md"><b>参与贡献</b></a>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a>
</p>

<br>

<img src="docs/media/mcp-session.gif" alt="左侧是一份需求说明，以及智能体对 Culm 的调用：先是 describe，然后是五次 write，每次都返回修订号和检查结果。右侧的网站随着每次写入逐步成形，从空白页面变成一家建筑事务所的网站。" width="100%">

<p align="center"><sub>一段加速播放的真实录屏：对 Culm MCP 服务器的真实调用，以及由此生成的网站。</sub></p>

## 快速开始

Culm 需要 Node.js 22.18 或更高版本。这些软件包目前是测试版（beta）。

```sh
npx culmjs init my-site
cd my-site
npm install
npm run dev
```

现在你有了一个空白的单页网站，保存后会自动刷新。接下来让智能体来构建它：把[**一段提示词**](https://culm.dev/start)复制到任意编程智能体中，或者自行[连接 MCP 服务器](#connect-an-agent)。

| 命令            | 作用                                         |
| --------------- | -------------------------------------------- |
| `npm run dev`   | 预览网站，保存后自动刷新                     |
| `npm run check` | 校验每个页面，并在 Chrome 中测量             |
| `npm run build` | 把网站写入 `dist/`，可部署到任意静态托管服务 |

其他命令用 `npx --no culm <command>` 运行：如果网站还没有安装依赖，`--no` 会阻止 npx 从 npm 安装一个名为 `culm` 的软件包。

## 工作原理

```mermaid
flowchart LR
  A["智能体"] -- "通过 MCP 发送修改" --> B["Culm 检查"]
  B -- "拒绝，并说明原因" --> A
  B -- "整体保存" --> C["一份 JSON 文档"]
  C --> D["编译器"]
  D --> E["静态 HTML 和 CSS"]
```

智能体从不编写框架代码，它以数据的形式发送修改：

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

Culm 的答复清楚到智能体可以直接据此行动：

> "visit": It links to "/visit", and the site has no such page that is on, so it is drawn as a link that goes nowhere.
>
> （意思是：`visit` 指向 `/visit`，但网站没有启用这样的页面，所以它会显示为一个没有去处的链接。）

## 为什么选择 Culm

- **是数据，不是代码。** 网站是一份带版本的 JSON 文档：页面、共用的页眉和页脚、可复用组件以及外观。违反规则的修改会被拒绝并说明原因，而且不会写入任何内容。
- **静态输出。** 编译器输出 HTML 和 CSS。页面不需要框架运行时，也不需要水合（hydration）。下文基准测试中的四个静态网站，脚本体积的中位数为 581 B。
- **为 MCP 而生。** `culm mcp` 把网站提供给任意 [MCP](https://docs.culm.dev/mcp-server) 客户端：`describe`、`write`、`find`、`measure`、`render` 和 `build`。每次 `write` 最多接受 32 个有序修改。
- **在真实浏览器中检查。** `culm check` 会在 Chrome 中以桌面和手机宽度加载每个页面，在别人看到之前就报告布局问题。
- **自带动效和图形。** 入场动画、滚动轨道、固定元素和拆分文字都是[经过检查的字段](docs/motion.md)，[图表和形状](docs/shapes.md)也是。
- **智能体也能读。** 只需一项设置，每个页面都会有一份对应的 [Markdown 版本](https://docs.culm.dev/reading)，网站也会有一份 `llms.txt`。
- **其余功能按需开启。** [实时数据](https://docs.culm.dev/live-data)、[孤岛（islands）](https://docs.culm.dev/islands)、[软件包](https://docs.culm.dev/packages)以及[供浏览器智能体使用的声明式工具](https://docs.culm.dev/actions)默认关闭，由你决定是否开启。每项功能的文档都写明了限制，依赖它之前请先阅读。

## 用 Culm 构建的网站

<table>
  <tr>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/nightline-rail/"><img src="https://culm.dev/assets/examples/nightline-rail-640.webp" alt="Nightline 的首屏"></a><br>
      <strong><a href="https://culmjs.github.io/examples/nightline-rail/">Nightline</a></strong><br>
      一家卧铺列车公司，从时刻表到车票
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/khaneh-yazd/"><img src="https://culm.dev/assets/examples/khaneh-yazd-640.webp" alt="Khaneh 的首屏"></a><br>
      <strong><a href="https://culmjs.github.io/examples/khaneh-yazd/">Khaneh</a></strong><br>
      一家庭院酒店，波斯语和英语双语
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/undertow-studio/"><img src="https://culm.dev/assets/examples/undertow-studio-640.webp" alt="Undertow 的首屏"></a><br>
      <strong><a href="https://culmjs.github.io/examples/undertow-studio/">Undertow</a></strong><br>
      声光装置艺术，配有三个着色器
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/strata-supply/"><img src="https://culm.dev/assets/examples/strata-supply-640.webp" alt="Strata Supply 的首屏"></a><br>
      <strong><a href="https://culmjs.github.io/examples/strata-supply/">Strata Supply</a></strong><br>
      一家家居用品商店，共 18 个页面
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/halyard-ops/"><img src="https://culm.dev/assets/examples/halyard-ops-640.webp" alt="Halyard 的首屏"></a><br>
      <strong><a href="https://culmjs.github.io/examples/halyard-ops/">Halyard</a></strong><br>
      一个货运运营控制台
    </td>
    <td width="33%" valign="top">
      <a href="https://culmjs.github.io/examples/saltmarsh-weekly/"><img src="https://culm.dev/assets/examples/saltmarsh-weekly-640.webp" alt="Saltmarsh Weekly 的首屏"></a><br>
      <strong><a href="https://culmjs.github.io/examples/saltmarsh-weekly/">Saltmarsh Weekly</a></strong><br>
      一本关于海岸的周刊
    </td>
  </tr>
</table>

[**查看全部 64 个示例**](https://culm.dev/examples)：网站、带有智能体工具的网站，以及交互界面（surface）。其中 56 个可在线访问，[全部源代码](https://github.com/Culmjs/examples)均已公开。示例中的公司均为虚构。

<a id="connect-an-agent"></a>

## 连接智能体

最快的方式是使用 [culm.dev/start 上的提示词](https://culm.dev/start)。如需自行设置，请在你的智能体宿主程序中添加一个 stdio MCP 服务器：

| 设置     | 值                              |
| -------- | ------------------------------- |
| 命令     | `<site>/node_modules/.bin/culm` |
| 参数     | `["mcp"]`                       |
| 工作目录 | `culm.json` 所在的文件夹        |

[MCP 参考文档](docs/mcp.md)介绍了各个工具、`write` 操作及示例，以及 `culm mcp --full` 提供的完整编辑 API。

<a id="how-it-compares"></a>

<a id="benchmarks"></a>

## 基准测试

2026 年 11 月 26 日，我们用同样的四份需求说明，分别用 Culm 以及 Astro 7.4.13 加普通 CSS 各构建了一次，即每个框架四个网站。智能体是 Codex CLI 中低推理强度的 `gpt-6.1-terra`。两个框架都通过了所有功能检查。

| 各四个网站，2026 年 11 月 26 日   |     Culm |    Astro |
| --------------------------------- | -------: | -------: |
| 智能体构建时间，中位数            |  68.29 s | 119.80 s |
| 输入 token，四个网站合计          |  483,591 |  612,624 |
| 每个网站的成本，平均值，计入缓存  |  $0.0353 |  $0.0524 |
| 页面脚本体积，中位数              |    581 B |      0 B |
| 移动端 LCP，中位数，CPU 降速 4 倍 | 214.0 ms | 426.0 ms |

这些是针对简短需求的实验室结果，并不是框架排名。在对另一组网站（同样四份需求，每个框架八个网站）的视觉盲评中，满分 20 分，Culm 得 17.875 分，Astro 得 19.375 分；Astro 赢了六组，两组打平，Culm 一组未赢。2026 年 12 月 5 日，我们用更新版本的 Culm 重新构建了 Culm 的网站，智能体会话时间中位数为 52.1 秒，而之前是 68.29 秒。[culm.dev](https://culm.dev/compare) 把[那次结果](docs/comparison/stage-10d-astro-rerun.md)与上面的 Astro 数据并列展示，Astro 的数据没有重新测量。查看[全部测量数据、截图和方法](docs/comparison/README.md)，其中也包括在滚动动效方面与 Astro 加 GSAP 的比较。

<details>
<summary><strong>Culm 与 Astro、GrapesJS、Puck、A2UI 和 json-render 的比较</strong></summary>

<br>

各项目提供的能力，依据我们在 2026 年 12 月对其公开文档的阅读。● 原生：项目的核心能力。◐ 部分支持，或需要通过集成或自行开发实现。– 不是主要能力。这里比较的是架构，不是性能。Culm 的[孤岛](https://docs.culm.dev/islands)在浏览器中绘制，并覆盖静态后备内容，其模块不会在构建时渲染。

| 能力                     | Culm | Astro | GrapesJS | Puck | A2UI | json-render |
| ------------------------ | :--: | :---: | :------: | :--: | :--: | :---------: |
| 静态网站编译             |  ●   |   ●   |    ●     |  ◐   |  –   |      ◐      |
| 结构化文档编写           |  ●   |   ◐   |    ●     |  ●   |  ●   |      ●      |
| 经过检查的智能体编辑操作 |  ●   |   ◐   |    ◐     |  ◐   |  ◐   |      ◐      |
| 浏览器布局评估           |  ●   |   ◐   |    ◐     |  ◐   |  –   |      –      |
| 原生动效引擎             |  ●   |   ◐   |    ◐     |  ◐   |  –   |      ◐      |
| 选择性水合               |  ◐   |   ●   |    ◐     |  ◐   |  –   |      –      |
| 可视化拖放编辑器         |  –   |   ◐   |    ●     |  ●   |  ◐   |      ◐      |
| 生成式 UI                |  ●¹  |   ◐   |    ◐     |  ◐   |  ●   |      ●      |
| 跨平台原生 UI            |  –   |   –   |    –     |  –   |  ●   |      ●      |
| 设计生态                 |  ◐   |   ●   |    ●     |  ●   |  ●   |      ●      |
| 第三方扩展机制           |  ●   |   ●   |    ●     |  ●   |  ●   |      ●      |

¹ 实验性：[`@culmjs/surface`](packages/surface)。

</details>

## 软件包

| 软件包                                | 说明                                                                                         | 状态 |
| ------------------------------------- | -------------------------------------------------------------------------------------------- | ---- |
| [`@culmjs/core`](packages/core)       | 网站文档、校验、经过检查的操作以及静态编译器。没有运行时依赖。                               | Beta |
| [`@culmjs/tools`](packages/tools)     | `culm` 命令：`init`、`dev`、`check`、`build`、`add`、`mcp`。还包含文件夹存储和 Chrome 检查。 | Beta |
| [`culmjs`](packages/culmjs)           | `culm` 命令的简短名称，让 `npx culmjs init my-site` 就能创建网站。它本身不含代码。           | Beta |
| [`@culmjs/webmcp`](packages/webmcp)   | 把页面声明的工具提供给浏览器自带的智能体。仅在 Chromium 中验证过。                           | 实验 |
| [`@culmjs/surface`](packages/surface) | 在你自己产品页面的某个区域内绘制一份单页 Culm 文档，并通过经过检查的操作来修改它。           | 实验 |

## 文档

- **从这里开始：**[Culm 是什么](https://docs.culm.dev/overview)、[文件夹网站](https://docs.culm.dev/folder)和[命令行工具](https://docs.culm.dev/cli)。
- **编写网站：**[网站的文件](docs/folder-sites.md)、[节点一览](docs/nodes.md)、[状态和标签页](docs/states.md)、[列表和行](docs/lists.md)、[动效](docs/motion.md)、[图表和形状](docs/shapes.md)以及[表单](docs/forms.md)。
- **深入了解：**[插件](docs/plug-ins.md)、[交互界面（surface）](https://docs.culm.dev/surfaces)、[生成式 UI](https://docs.culm.dev/generative-ui)，以及[阅读](https://docs.culm.dev/reading)，即 `llms.txt` 和每个页面的 Markdown 版本。
- **了解限制：** 构建出的页面仅在 Chromium 中测试过，[浏览器](docs/overview.md#browsers)一节列出了页面所依赖的特性。[网站策略](https://docs.culm.dev/policy)限制页面加载和发送的内容，但不限制链接的去向；在 GitHub Pages 上，它只是一个 `<meta>` 标签。

文档网站和链接的文档目前只有英文。[`Culmjs/docs`](https://github.com/Culmjs/docs) 存放文档网站的源代码。[一项浏览器测试](packages/tools/__browser__/cuj6.spec.ts)会在真实浏览器中运行一个示例应用，涵盖实时数据、登录、孤岛和软件包。

## 参与贡献

Culm 是由 [Mehdi Yazdani](https://github.com/yazdanimehdi) 开发的测试版项目，来自真实网站的反馈最有帮助。想写代码，可以从 [good first issue](https://github.com/Culmjs/core/labels/good%20first%20issue) 开始。你可以[报告错误，或告诉我们测试版的使用体验](https://github.com/Culmjs/core/issues/new/choose)；要参与开发 Culm 本身或试用尚未发布的改动，请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。所有参与者都应遵守[行为准则](CODE_OF_CONDUCT.md)。安全漏洞请按照 [SECURITY.md](SECURITY.md) 的说明私下报告。

## 许可证

[MIT](LICENSE)，内置图标另附[第三方声明](THIRD_PARTY_NOTICES)。[品牌素材](docs/brand)有单独的[使用规则](docs/brand/BRAND-RULES.txt)。

---

本文译自英文版 [README](README.md)。如有出入，以英文版为准。欢迎提交改进译文的 pull request。
