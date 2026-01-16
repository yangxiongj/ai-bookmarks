# AI Bookmarks

使用 AI 自动整理和分类浏览器书签的工具。

## 功能

- 📖 **解析书签** - 从 Chrome 导出的 HTML 文件提取书签
- 🔍 **检测有效性** - 支持代理模式和阿里 DoH 模式检测域名
- 🤖 **AI 分类** - 使用 AI 自动将书签归类到预设目录结构
- 📤 **导出书签** - 生成可导入浏览器的 HTML 文件

## 快速开始

```bash
# 安装依赖
npm install

# 复制配置文件
cp .env.example .env

# 编辑 .env 配置 AI API Key

# 一键执行全流程
npm run all
```

## 使用步骤

1. 从 Chrome 导出书签为 HTML 文件，命名为 `源文件.html`
2. 运行 `npm run parse` 解析书签
3. 运行 `npm run check` 检测失效链接
4. 运行 `npm run categorize` AI 自动分类
5. 运行 `npm run export` 导出整理后的书签
6. 将 `导出书签.html` 导入浏览器

## 配置说明

```env
# AI API 配置
AI_API_URL=https://api.openai.com
AI_API_KEY=your_api_key
AI_MODEL=gpt-3.5-turbo

# 代理配置（可选，不配置则使用阿里 DoH 检测）
PROXY_HOST=127.0.0.1
PROXY_PORT=7890

# 检测配置
CHECK_CONCURRENCY=10
TEST_MODE=false
TEST_LIMIT=10
```

## 自定义分类

编辑 `bookmarks_structure.json` 自定义你的书签目录结构。

## 命令

| 命令 | 说明 |
|------|------|
| `npm run parse` | 解析书签 HTML |
| `npm run check` | 检测 URL 有效性 |
| `npm run categorize` | AI 分类 |
| `npm run export` | 导出书签 |
| `npm run all` | 一键执行全流程 |

## 运行示例

```
npm run all

> ai-bookmarks@1.0.0 all
> node parse_bookmarks.js && node check_urls.js && node categorize_bookmarks.js && node export_bookmarks.js

读取源文件: 源文件.html
解析书签...

检测模式: 阿里 DoH (无代理)
检测进度: 20/20 (100%)

检测完成! 耗时: 0.5秒
域名总计: 20, 成功: 20, 失败: 0, 跳过: 0
结果已保存到 url_check_result.json
没有检测到明确失效的书签，无需清理

=== 书签 AI 分类工具 ===

加载书签数据...
共 20 个书签

加载分类结构...
共 29 个分类路径

未分类书签: 20 个

分成 2 批，每批 10 个
并发数: 30

开始 AI 分类...

批次 2/2 完成
批次 1/2 完成

保存结果...

=== 完成 ===
耗时: 19.0 秒
已分类: 20/20
本次成功: 20
本次失败: 0

读取书签数据...
共 20 个书签
已分类: 20, 未分类: 0
构建目录树...
生成 HTML...
写入文件: 导出书签.html
完成！可以在 Chrome 中导入该文件。
```

## License

MIT
