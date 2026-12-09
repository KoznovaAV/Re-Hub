"""Measure the existing client directory with the H-00 4000-client test database."""
import argparse
import json
import os
from time import perf_counter

from playwright.sync_api import expect, sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    parser.add_argument("--chromium")
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--cpu", type=int, default=1)
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium,
                                     args=["--no-sandbox","--no-zygote","--disable-gpu"])
        for _ in range(args.runs):
            page = browser.new_page(viewport={"width":1440,"height":930})
            page.set_default_timeout(120000)
            cdp = page.context.new_cdp_session(page)
            cdp.send("Emulation.setCPUThrottlingRate", {"rate":args.cpu})
            page.goto(args.url)
            page.get_by_label("Логин").fill("admin")
            page.get_by_label("Пароль").fill(os.environ["QA_SESSION_PASSWORD"])
            page.get_by_role("button",name="Войти",exact=True).click()
            open_list = page.get_by_role("button", name="Настроить список обзвона", exact=True)
            expect(open_list).to_be_visible(timeout=120000)
            start = perf_counter()
            open_list.click()
            expect(page.get_by_text("Найдено: 4000",exact=True)).to_be_visible(timeout=120000)
            page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
            open_ms = round((perf_counter()-start)*1000)
            rows = page.locator("tbody tr").count()
            nodes = page.locator("*").count()
            start = perf_counter()
            page.get_by_label("Поиск", exact=True).fill("BCH04000")
            expect(page.locator("tbody tr")).to_have_count(1)
            expect(page.locator("tbody")).to_contain_text("BCH04000")
            page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
            print(json.dumps({"open_ms":open_ms,"search_ms":round((perf_counter()-start)*1000),
                              "rows":rows,"elements":nodes,"cpu_throttle":args.cpu}),flush=True)
            if rows < 4000:
                page.get_by_label("Поиск", exact=True).fill("")
                expect(page.locator("tbody tr")).to_have_count(50)
                page.get_by_role("button",name="Следующая страница").click()
                expect(page.get_by_text("51–100 из 4000")).to_be_visible()
                page.get_by_label("Выбрать всех").check()
                expect(page.get_by_role("button",name="Добавить в пул (4000)")).to_be_enabled()
                with page.expect_download() as downloaded:
                    page.get_by_role("button",name="Выгрузить список CSV").click()
                with open(downloaded.value.path(),encoding="utf-8-sig") as file:
                    assert sum(1 for _ in file)==4001
            page.close()
        browser.close()


if __name__ == "__main__":
    main()
