"""阅屿 Read Isle · MCP Server

把你的书架暴露成标准 MCP 工具，让支持 MCP 的 AI 助手（Claude、ChatGPT、Cursor 等）
能够直接查询你读过的书、排行榜和阅读统计。

数据来源（二选一，通过环境变量配置）：
  1. READ_ISLE_BACKUP_FILE   阅屿「导出备份」得到的 JSON 文件（推荐：不需要任何密钥，离线可用）
  2. SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (+ READ_ISLE_USER_ID)   实时读取云端数据

重要：service role 密钥拥有绕过行级安全策略的权限，只能放在自己电脑的环境变量里，
不要写进任何文件、不要提交到仓库、不要发给任何人。只有你一个人使用这个书架时才建议使用。
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

from mcp.server.mcpserver import MCPServer  # 官方 SDK 2.x（旧版叫 FastMCP）

TIER_ORDER = ["top0", "顶级", "还行吧", "NPC", "拉"]
TIER_ALIAS = {"夯": "top0", "人上人": "还行吧"}
MAX_RESULTS = 100

mcp = MCPServer(
    name="read-isle",
    instructions=(
        "这是用户的个人阅读记录（阅屿 Read Isle）。"
        "查询读过的书用 list_books 或 search_books；查看喜欢书籍排行榜用 get_ranking；"
        "统计阅读量用 reading_stats。评价等级从高到低为：top0、顶级、还行吧、NPC、拉。"
        "返回结果里的 source 字段说明数据来自备份文件还是云端，引用时请注明数据的时间范围。"
    ),
)


class DataSourceError(RuntimeError):
    pass


def _norm_tier(value) -> str:
    value = str(value or "").strip()
    return TIER_ALIAS.get(value, value)


def load_books() -> list[dict]:
    """读取全部书籍，统一字段名，并兼容旧评级名。"""
    backup = os.environ.get("READ_ISLE_BACKUP_FILE", "").strip()
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    raw: list = []
    if backup:
        path = Path(backup).expanduser()
        if not path.is_file():
            raise DataSourceError(f"找不到备份文件：{path}")
        data = json.loads(path.read_text(encoding="utf-8"))
        raw = data.get("books", data) if isinstance(data, dict) else data
        if not isinstance(raw, list):
            raise DataSourceError("备份文件里没有 books 列表。")
    elif url and key:
        user_id = os.environ.get("READ_ISLE_USER_ID", "").strip()
        query = "select=books,updated_at" + (f"&user_id=eq.{user_id}" if user_id else "")
        req = urllib.request.Request(
            f"{url}/rest/v1/reading_data?{query}",
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                rows = json.load(resp)
        except urllib.error.HTTPError as exc:
            raise DataSourceError(f"读取 Supabase 失败（HTTP {exc.code}），请检查地址和密钥。") from exc
        except urllib.error.URLError as exc:
            raise DataSourceError(f"连接 Supabase 失败：{exc.reason}") from exc
        if not rows:
            raise DataSourceError("云端没有找到书架数据，请检查 READ_ISLE_USER_ID。")
        if len(rows) > 1:
            raise DataSourceError("云端有多个用户的数据，请设置 READ_ISLE_USER_ID 指定要读取的用户。")
        raw = rows[0].get("books") or []
    else:
        raise DataSourceError(
            "尚未配置数据来源：请设置 READ_ISLE_BACKUP_FILE（导出的备份 JSON），"
            "或设置 SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY。"
        )

    books = []
    for item in raw:
        if not isinstance(item, dict) or not str(item.get("title") or "").strip():
            continue
        item = dict(item)
        item["ratingGroup"] = _norm_tier(item.get("ratingGroup"))
        books.append(item)
    return books


def _tier_level(tier: str) -> int:
    return TIER_ORDER.index(tier) if tier in TIER_ORDER else len(TIER_ORDER)


def _rank_key(book: dict):
    order = book.get("rankOrder")
    return (0, int(order)) if isinstance(order, (int, float)) else (1, 0)


def _brief(book: dict) -> dict:
    protagonists = book.get("protagonists") or []
    if isinstance(protagonists, str):
        protagonists = [p for p in protagonists.replace("，", "、").split("、") if p]
    finish = str(book.get("finishDate") or "")
    return {
        "title": str(book.get("title") or "").strip(),
        "author": str(book.get("author") or "").strip() or None,
        "status": str(book.get("status") or "").strip() or None,
        "rating": book.get("ratingGroup") or None,
        "type": str(book.get("type") or "").strip() or None,
        "protagonists": protagonists or None,
        "words": int(book.get("words") or 0) or None,
        "chapters": int(book.get("chapterCount") or 0) or None,
        "start_date": str(book.get("startDate") or "") or None,
        "finish_date": finish or None,
        "quote": (str(book.get("quote") or "").strip() or None),
    }


def _wrap(payload: dict) -> dict:
    """在结果里附上数据新鲜度，避免 AI 把旧数据当成实时数据。"""
    stamp = os.environ.get("READ_ISLE_BACKUP_FILE", "").strip() or "实时云端数据"
    return {"source": stamp, **payload}


@mcp.tool()
def list_books(status: str = "", rating: str = "", limit: int = 50) -> dict:
    """列出书架里的书。

    Args:
        status: 按阅读状态筛选，例如 "已完结" 或 "阅读中"；留空表示全部。
        rating: 按评价等级筛选，只能是 top0、顶级、还行吧、NPC、拉 之一；留空表示全部。
        limit: 最多返回多少本，默认 50，最大 100。
    """
    books = load_books()
    if status:
        books = [b for b in books if b.get("status") == status]
    if rating:
        tier = _norm_tier(rating)
        books = [b for b in books if b.get("ratingGroup") == tier]
    books.sort(key=lambda b: (str(b.get("finishDate") or ""), str(b.get("createdAt") or "")), reverse=True)
    limit = max(1, min(int(limit or 50), MAX_RESULTS))
    return _wrap({"count": len(books), "returned": min(limit, len(books)), "books": [_brief(b) for b in books[:limit]]})


@mcp.tool()
def search_books(keyword: str, limit: int = 20) -> dict:
    """按关键词查找书：会匹配书名、作者、主角、类型、摘录和阅读笔记。

    Args:
        keyword: 搜索关键词。
        limit: 最多返回多少本，默认 20，最大 100。
    """
    keyword = (keyword or "").strip()
    if not keyword:
        raise ValueError("keyword 不能为空。")
    needle = keyword.lower()

    def matches(book: dict) -> bool:
        haystack = " ".join(
            str(book.get(field) or "")
            for field in ("title", "author", "protagonists", "type", "quote", "notes", "relationshipTags")
        ).lower()
        return needle in haystack

    found = [b for b in load_books() if matches(b)]
    limit = max(1, min(int(limit or 20), MAX_RESULTS))
    return _wrap({"keyword": keyword, "count": len(found), "books": [_brief(b) for b in found[:limit]]})


@mcp.tool()
def get_ranking() -> dict:
    """获取喜欢书籍排行榜：每个评价等级内部的名次，从高到低排列。"""
    books = load_books()
    ranking: dict[str, list[dict]] = {}
    for tier in TIER_ORDER:
        ranked = sorted((b for b in books if b.get("ratingGroup") == tier), key=_rank_key)
        ranking[tier] = [{"rank": i + 1, "title": b["title"], "author": b.get("author") or None} for i, b in enumerate(ranked)]
    return _wrap({"tier_order": TIER_ORDER, "ranking": ranking})


@mcp.tool()
def reading_stats(year: int = 0) -> dict:
    """统计阅读情况：阅读本数、总字数、各评价等级和各题材的数量。

    Args:
        year: 统计哪一年读完的书，例如 2026；0 或留空表示全部年份。
    """
    books = [b for b in load_books() if b.get("status") == "已完结"]
    if year:
        books = [b for b in books if str(b.get("finishDate") or "").startswith(str(year))]
    years = sorted({str(b.get("finishDate") or "")[:4] for b in books if b.get("finishDate")}, reverse=True)
    return _wrap(
        {
            "scope": str(year) if year else "全部年份",
            "finished_books": len(books),
            "total_words": sum(int(b.get("words") or 0) for b in books),
            "by_rating": dict(Counter(b.get("ratingGroup") or "未评价" for b in books).most_common()),
            "by_type": dict(Counter((str(b.get("type") or "未分类").split("、")[0].strip() or "未分类") for b in books).most_common()),
            "finished_years": years,
        }
    )


def main() -> None:
    try:
        load_books()
    except DataSourceError as exc:
        # 启动时就检查数据来源，问题在启动时暴露，而不是等到第一次调用工具才失败。
        print(f"[read-isle] 数据来源未就绪：{exc}", file=sys.stderr)
    except Exception as exc:  # 备份文件损坏等情况
        print(f"[read-isle] 读取数据来源失败：{exc}", file=sys.stderr)
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
