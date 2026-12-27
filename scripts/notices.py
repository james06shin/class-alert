"""Collect the first page of each public board. No LMS sessions or user data."""
from datetime import date, datetime, timezone
from html import unescape
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
FILE = ROOT / "notices.json"
BOARDS = {
    "ku-study": ("ku", "학사", "https://www.korea.ac.kr/ko/567/subview.do"),
    "ku-grant": ("ku", "장학", "https://www.korea.ac.kr/ko/568/subview.do"),
    "ku-cs": ("ku", "정보대학 학부", "https://info.korea.ac.kr/info/board/notice_under.do"),
    "ku-cs-grant": ("ku", "정보대학 장학", "https://info.korea.ac.kr/info/board/scholarship_under.do"),
    "hy-grant": ("hy", "서울 장학", "https://sc.hanyang.ac.kr/-12"),
    "hy-cs": ("hy", "컴퓨터소프트웨어학부", "https://software.hanyang.ac.kr/-06-1"),
    "kh-study": ("kh", "학사", "https://www.khu.ac.kr/kor/user/bbs/BMSR00040/list.do?menuNo=200317"),
    "kh-grant": ("kh", "장학", "https://www.khu.ac.kr/kor/user/bbs/BMSR00040/list.do?menuNo=200318"),
    "kh-general": ("kh", "일반", "https://www.khu.ac.kr/kor/user/bbs/BMSR00040/list.do?menuNo=200316"),
}


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def plain(markup):
    parser = Text()
    parser.feed(markup)
    return " ".join(" ".join(parser.parts).split())


def extract(board, source):
    school, _, base = BOARDS[board]
    rows = re.findall(r"<tr\b[^>]*>(.*?)</tr>", source, re.S | re.I)
    if school == "hy":
        rows = re.findall(r"<h4\b[^>]*>(.*?)</h4>\s*<p>(.*?)</p>", source, re.S | re.I)
    items = {}
    for fragment in rows:
        if school == "hy":
            content, timing = fragment
            m = re.search(r"viewMessage\((\d+),\s*true,", content)
            if not m:
                continue
            num = m[1]
            ns = "kr_ac_hanyang_bbs_web_portlet_BbsPortlet"
            url = (f"{base}?p_p_id={ns}&p_p_lifecycle=0&p_p_state=normal&p_p_mode=view"
                   f"&_{ns}_action=view_message&_{ns}_messageId={num}")
        else:
            cells = re.findall(r"<td\b[^>]*>(.*?)</td>", fragment, re.I | re.S)
            if len(cells) < 5:
                continue
            content = cells[1]
            if school == "kh":
                m = re.search(r"javascript:view\('(\d+)'", content)
                if not m:
                    continue
                num = m[1]
                url = base.replace("/list.do", "/view.do") + "&boardId=" + num
                timing = cells[3]
            elif board.startswith("ku-cs"):
                m = re.search(r"[?&]articleNo=(\d+)", unescape(content))
                if not m:
                    continue
                num = m[1]
                url = f"{base}?mode=view&articleNo={num}"
                timing = cells[4]
            else:
                m = re.search(r"jf_view\('(\d+)','([23])','ko'\)", content)
                if not m:
                    continue
                num = m[1]
                url = f"https://www.korea.ac.kr/portalBoard/ko/{m[2]}/{num}/portalBoardView.do"
                timing = cells[3]
        anchor = re.search(r"<a\b[^>]*>(.*?)</a>", content, re.S | re.I)
        when = re.search(r"(20\d\d)[.-]\s*(\d{1,2})[.-]\s*(\d{1,2})", plain(timing))
        if not anchor or not when:
            continue
        title = plain(anchor[1])
        if not title or len(title) > 400:
            continue
        stamp = date(*map(int, when.groups())).isoformat()
        items[num] = dict(id=board + "-" + num, title=title, date=stamp, url=url)
    if not items:
        raise ValueError("No usable posts")
    return sorted(items.values(), key=lambda x: x["date"], reverse=True)[:45]


def read_board(key, url):
    request = Request(url, headers={"User-Agent": "ClassAlert/1.0 (https://github.com/james06shin/class-alert)"})
    with urlopen(request, timeout=14) as response:
        if urlsplit(response.url)[:2] != urlsplit(url)[:2]:
            raise ValueError("Unexpected site")
        return extract(key, response.read(2_000_000).decode("utf-8-sig"))


def collect(previous, fetch=read_board):
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    result = {"updated": now, "boards": {}}
    for key, (school, label, url) in BOARDS.items():
        old = previous.get("boards", {}).get(key, {})
        current = dict(school=school, label=label, url=url)
        try:
            posts = fetch(key, url)
            current.update(posts=posts, checked=now, stale=False)
            print(key, len(posts))
        except (OSError, ValueError) as err:
            print(key, "kept last results", type(err).__name__, getattr(err, "code", ""), file=sys.stderr)
            current.update(posts=old.get("posts", []), checked=old.get("checked"), stale=True)
        result["boards"][key] = current
    return result


if __name__ == "__main__":
    previous = json.loads(FILE.read_text(encoding="utf-8")) if FILE.exists() else {}
    result = collect(previous)
    if not any(not b["stale"] for b in result["boards"].values()):
        sys.exit("No sources available. Retaining previous feed.")
    FILE.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
