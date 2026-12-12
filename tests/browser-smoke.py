"""Run after building all three targets. Uses Chrome and isolated browser/SQLite data."""
import csv
import json
import os
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from uuid import uuid4
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def add_case(page, title):
    button(page, "新增用例").click()
    for field, value in {"topic": title, "category": "退款", "steps": "09:30 提交申请", "expected": "1.5 元到账"}.items():
        page.locator(f".case-editor [name={field}]").fill(value)
    button(page, "添加到脑图").click()
    expect(page.locator(".case-editor")).to_have_count(0)


def standalone(page):
    def respond(route):
        data = json.loads(route.request.post_data_json["messages"][-1]["content"])
        if "gaps" in data:
            answer = {"matches": [], "additions": []}
        elif "用户补充" in data["requirement"]:
            assert "优惠券" in data["requirement"] and "限领" in data["previousQuestion"]
            answer = {"summary": "已生成", "cases": [{
                "category": "优惠券", "id": "1", "priority": "P1", "topic": "限领 <2> & 领取",
                "precondition": "已领取两张", "basis": "限领两张",
                "checks": [{"action": "再次领取", "expected": "拒绝领取"}],
            }]}
        else:
            answer = {"summary": "待确认", "cases": [], "questions": ["每账号限领几张？"]}
        route.fulfill(json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    page.route("https://fixture.invalid/v1/chat/completions", respond)
    page.goto(Path("dist/next-ai-test-cases.html").resolve().as_uri())
    button(page, "模型设置").click()
    page.get_by_label("Base URL", exact=True).fill("https://fixture.invalid/v1")
    page.get_by_label("API Key", exact=True).fill(str(uuid4()))
    page.get_by_role("checkbox").check()
    button(page, "保存").click()
    page.get_by_label("需求正文", exact=True).fill("验证优惠券领取")
    expect(button(page, "使用邀请示例")).to_have_count(0)
    button(page, "发送").click()
    expect(page.get_by_label("待确认", exact=True)).to_contain_text("限领")
    expect(page.locator(".case-metrics strong")).to_have_text("0")
    expect(page.locator(".save-status")).to_have_text("会话已保存")
    page.reload()
    page.get_by_role("textbox", name="补充需求").fill("限领两张，超出拒绝领取")
    button(page, "发送").click()
    expect(page.locator(".canvas-surface")).to_contain_text("限领 <2> & 领取")
    page.set_viewport_size({"width": 375, "height": 700})
    button(page, "脑图").click()
    page.locator("summary[aria-label=导出用例]").click()
    with page.expect_download() as download:
        button(page, "导出 XMind").click()
    with ZipFile(download.value.path()) as archive:
        assert "拒绝领取" in archive.read("content.json").decode()


def web(page, url):
    page.goto(url)
    button(page, "折叠对话").click()
    other = page.context.new_page()
    other.goto(url)
    add_case(other, "另一页修改")
    expect(other.locator(".save-status")).to_have_text("会话已保存")
    add_case(page, "本页修改")
    expect(button(page, "另存为新会话")).to_be_visible()
    page.reload()
    button(page, "另存为新会话").click()
    expect(page.locator(".save-alert")).to_have_count(0)
    for tab, title in [(page, "本页修改"), (other, "另一页修改")]:
        tab.reload()
        tab.locator("summary[aria-label=导出用例]").click()
        with tab.expect_download() as download:
            button(tab, "导出 CSV").click()
        with download.value.path().open(encoding="utf-8-sig") as file:
            assert list(csv.reader(file))[1:] == [["退款-" + title, "P2", "无", "1. 09:30 提交申请", "1. 1.5 元到账"]]


def plugin(page, folder):
    with ZipFile("dist/codex-test-cases.zip") as archive:
        archive.extractall(folder)
    server = folder / "plugin/codex-test-cases/server/server.cjs"
    env = dict(os.environ, CODEX_TEST_CASE_DB=str(folder / "plugin.sqlite"))

    def call(*args, data=None):
        return json.loads(subprocess.check_output(["node", server, *args], env=env, input=json.dumps(data).encode()))

    case = {"category": "邀请", "priority": "P1", "precondition": "无", "steps": "打开链接", "expected": "拒绝加入"}
    suite = call("--tool", "create_suite", "--input", "-", data={
        "title": "验收", "requirement": "过期或撤销后拒绝加入", "cases": [dict(case, topic=t) for t in ("过期", "撤销")],
    })["structuredContent"]["suite"]
    page.goto(Path(call("--export-board", suite["id"])["boardPath"]).as_uri())
    page.get_by_label("选择 过期").check()
    button(page, "P1 过期").click()
    page.get_by_role("searchbox").fill("撤销")
    expect(page.locator(".cb-detail")).to_have_count(0)
    page.get_by_text("仅看已选", exact=False).first.click()
    expect(page.locator(".cb-list li")).to_have_count(1)
    page.locator(".cb-submit button").click()
    prompt = page.locator(".cb-feedback textarea").input_value()
    assert suite["cases"][0]["id"] in prompt and suite["cases"][1]["id"] not in prompt


with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
    folder = Path(temp)
    browser = playwright.chromium.launch(channel="chrome")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", str(port)],
                              env=dict(os.environ, TEST_CASES_DB_PATH=str(folder / "web.sqlite")))
    try:
        standalone(browser.new_page())
        for _ in range(100):
            with socket.socket() as sock:
                if sock.connect_ex(("127.0.0.1", port)) == 0:
                    break
            time.sleep(0.1)
        web(browser.new_context().new_page(), f"http://127.0.0.1:{port}")
        plugin(browser.new_page(), folder)
        print("PASS standalone, web, plugin")
    finally:
        server.terminate()
        server.wait(timeout=10)
        browser.close()
