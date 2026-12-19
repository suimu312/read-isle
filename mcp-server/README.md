# 阅屿 MCP Server

把你的阅屿书架变成标准的 MCP（Model Context Protocol）工具。配置一次之后，支持 MCP 的 AI 助手就能直接查询
你读过的书、喜欢书籍排行榜和阅读统计，例如：

- “我今年读完了几本书？总共多少字？”
- “我的 top0 排行榜第一名是哪本？”
- “我读过哪些主角叫林栖的书？”

MCP 是目前 AI 助手连接外部工具和数据的主流开放标准，由 Linux 基金会下属的 Agentic AI Foundation 维护。

## 提供的工具

| 工具 | 作用 |
|---|---|
| `list_books` | 列出书架，可按阅读状态、评价等级筛选 |
| `search_books` | 按关键词搜索书名、作者、主角、类型、摘录和笔记 |
| `get_ranking` | 喜欢书籍排行榜，每个评价等级内的名次 |
| `reading_stats` | 阅读统计：本数、总字数、各评价等级和各题材数量 |

## 第一步：安装

需要 Python 3.10 或更高版本。

```bash
cd mcp-server
python -m venv .venv
```

- Windows：`.venv\Scripts\pip install -r requirements.txt`
- macOS / Linux：`.venv/bin/pip install -r requirements.txt`

## 第二步：选择数据来源（二选一）

**方式 A：备份文件（推荐）**

在阅屿网页里点击「导出备份」，得到一个 JSON 文件，然后把它的路径填进下面的配置里的 `READ_ISLE_BACKUP_FILE`。
这种方式不需要任何密钥，断网也能用。书架有变化后重新导出一次即可。

**方式 B：实时读取 Supabase**

在配置的环境变量里填写 `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` 和 `READ_ISLE_USER_ID`（你的账号 ID，在
Supabase 控制台的 Authentication → Users 里可以看到）。

> 注意：service role 密钥拥有绕过行级安全策略的权限，只能放在自己电脑的环境变量里。不要把它写进任何会提交的
> 文件，也不要发给别人。只有你一个人使用这个书架时才建议用这种方式。

## 第三步：在 AI 助手里配置

配置的结构是通用的，路径换成你电脑上的实际路径。

Claude Desktop（配置文件 `claude_desktop_config.json`）：

```json
{
  "mcpServers": {
    "read-isle": {
      "command": "C:/你的路径/read-isle/mcp-server/.venv/Scripts/python.exe",
      "args": ["C:/你的路径/read-isle/mcp-server/server.py"],
      "env": {
        "READ_ISLE_BACKUP_FILE": "C:/你的路径/阅屿备份.json"
      }
    }
  }
}
```

Cursor、WorkBuddy 等客户端的 `mcp.json` 结构相同。macOS / Linux 上 `command` 用
`.venv/bin/python` 即可。

配置后重启 AI 助手，它就能调用上面的四个工具了。

## 数据说明

- 数据只在你自己的电脑上读取，这个服务不会把书架数据发送到任何第三方服务器。
- AI 助手调用工具时，读到的内容会进入你和 AI 助手的对话，请只在你信任的助手里配置。
- 返回结果里的 `source` 字段会标明数据来自哪个备份文件或云端，方便判断数据的新旧。
