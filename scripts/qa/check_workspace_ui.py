"""Browser acceptance on the disposable 30-client H-00 fixture. Sets one owner and records one call."""
import argparse
import json
import os
from io import BytesIO
from pathlib import Path
from time import perf_counter

from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    parser.add_argument("--screenshots", type=Path, required=True)
    parser.add_argument("--chromium")
    parser.add_argument("--compare",type=Path,help="Directory of reference WebP screenshots from the same fixture and browser")
    args = parser.parse_args()
    args.screenshots.mkdir(parents=True, exist_ok=True)
    password = os.environ["QA_SESSION_PASSWORD"]
    errors = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium,
                                     args=["--no-sandbox", "--no-zygote", "--disable-gpu"])
        context = browser.new_context(viewport={"width": 1440, "height": 930},
                                      locale="ru-RU", color_scheme="light", reduced_motion="reduce")
        page = context.new_page()
        page.set_default_timeout(12000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(args.url)

        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        def shot(name):
            for toast in page.locator(".toast__close").all():
                if toast.is_visible():
                    toast.click()
            image = Image.open(BytesIO(page.screenshot())).convert("RGB")
            if args.compare:
                with Image.open(args.compare / (name + ".webp")) as reference:
                    assert reference.size == image.size, name
                    channels = ImageChops.difference(reference.convert("RGB"), image).split()
                    difference = ImageChops.lighter(ImageChops.lighter(channels[0],channels[1]),channels[2])
                    changed = sum(difference.histogram()[31:]) / (image.width * image.height)
                    assert changed <= .005, f"{name}: {changed:.2%} of pixels exceed 30/255"
            image.save(args.screenshots / (name + ".webp"), quality=86)
            return image

        def sign_in(user):
            page.get_by_label("Логин").fill(user)
            page.get_by_label("Пароль").fill(password)
            button("Войти").click()
            expect(button("Выйти")).to_be_visible()

        def navigation(label):
            menu = button("Разделы")
            if menu.is_visible() and menu.get_attribute("aria-expanded") == "false":
                menu.click()
            page.get_by_role("navigation", name="Основная навигация").get_by_role("button", name=label).click()

        def no_overflow():
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.locator("h1").inner_text()

        expect(button("Войти")).to_be_visible()
        page.locator(".login-art").evaluate("async () => { const i = new Image(); i.src='/styles/folio.webp'; await i.decode(); }")
        shot("login")
        start = perf_counter()
        sign_in("admin")
        expect(page.locator(".metric>b").first).to_have_text("12")
        measured = round(perf_counter() - start, 3)
        check = context.request.get(args.url.rstrip("/") + "/api/v1/workspace?limit=1000").json()
        assert check["meta"]["total"] == 30 and all(c["external_id"].startswith("BCH") for c in check["data"]), "Requires fresh H-00 fixture"
        expect(page.locator(".metric>b")).to_have_text(["12", "790", "5"])
        light = shot("dashboard-light")
        button("Тёмная тема").click()
        shot("dashboard-dark")
        button("Светлая тема").click()
        # Clear hover and focus before the same-view pixel comparison.
        page.mouse.move(0,0)
        page.locator(":focus").evaluate_all("els => els.forEach(el => el.blur())")
        assert ImageChops.difference(light, Image.open(BytesIO(page.screenshot())).convert("RGB")).getbbox() is None
        page.locator(".period-bar").first.click()
        expect(page.locator(".chart-readout")).to_contain_text("II кв.")
        page.locator(".dial-legend button").first.click()
        expect(page.locator(".dial b")).to_have_text("12")
        page.get_by_label("Период документов").select_option("2026Q2")
        expect(page.locator(".dashboard .page__subtitle")).to_contain_text("II кв.")
        page.get_by_label("Период документов").select_option("2026Q3")
        page.locator(".side-tools button").click()
        button("Сколько кандидатов на обзвон?").click()
        expect(page.locator(".answer strong")).to_contain_text("12")
        page.get_by_label("Ваш вопрос").fill("Космическая погода")
        button("Спросить").click()
        expect(page.locator(".answer strong")).to_contain_text("Выберите")
        page.keyboard.press("Escape")
        expect(page.locator(".assistant-pane")).to_have_count(0)
        button("Настроить список обзвона").click()
        page.get_by_label("Только кандидаты на обзвон").check()
        expect(page.locator("tbody tr")).to_have_count(12)
        with page.expect_download() as downloaded:
            button("Выгрузить список CSV").click()
        assert len(Path(downloaded.value.path()).read_text(encoding="utf-8-sig").splitlines()) == 13
        page.get_by_label("Выбрать всех").check()
        page.get_by_role("button", name="Добавить в пул (12)", exact=True).click()
        expect(page.get_by_text("Добавлено в пул", exact=True)).to_be_visible()
        navigation("Импорт данных")
        page.locator("input[type=file]").set_input_files({"name":"empty.xlsx","mimeType":"application/octet-stream","buffer":b""})
        expect(page.get_by_text("Не удалось проверить файл",exact=True)).to_be_visible()
        page.get_by_text("Настройка формата файла",exact=True).click()
        fixtures = Path(__file__).resolve().parents[2] / "parser-service/tests/fixtures/t04"
        page.get_by_role("textbox",name="Настройка формата файла").fill((fixtures / "clients.context.json").read_text())
        page.locator("input[type=file]").set_input_files(fixtures / "clients.xlsx")
        expect(page.get_by_text("Предпросмотр импорта",exact=True)).to_be_visible()
        expect(button("Подтвердить импорт")).to_be_visible()
        button("Отменить").click()
        navigation("История и аналитика")
        expect(page.get_by_text("Тестовые данные")).to_have_count(0)
        expect(page.locator(".period-bar")).to_have_count(2)
        page.set_viewport_size({"width":390,"height":844})
        for view in ["Главная","Клиенты","Работа с клиентами","История и аналитика","Импорт данных"]:
            navigation(view)
            no_overflow()
            if view=="Главная":
                shot("dashboard-mobile")
        button("Выйти").click()
        page.set_viewport_size({"width":1440,"height":930})
        sign_in("operator-a")
        expect(page.get_by_role("navigation",name="Основная навигация").get_by_role("button")).to_have_count(1)
        page.get_by_role("tab", name="Свободные").click()
        row = page.locator("tbody tr").first
        name = row.locator(".table__primary").inner_text()
        row.get_by_role("button",name="Взять в работу").click()
        expect(page.get_by_text("Клиент в работе",exact=True)).to_be_visible()
        page.get_by_role("tab", name="Мои клиенты").click()
        page.get_by_label("Поиск в очереди").fill(name)
        expect(page.locator("tbody tr")).to_have_count(1)
        shot("operator-queue")
        button("Открыть").click()
        button("Зафиксировать взаимодействие").click()
        expect(page.get_by_role("dialog")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("dialog")).to_have_count(0)
        button("Зафиксировать взаимодействие").click()
        page.get_by_label("Дата события").fill("2026-12-01")
        page.get_by_label("Итог звонка").select_option("Недозвон")
        button("Сохранить").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        expect(page.get_by_text("Недозвон",exact=True).first).to_be_visible()
        page.locator(".side-tools button").click()
        button("Какие клиенты закреплены за мной?").click()
        expect(page.locator(".answer strong")).to_contain_text("1")
        expect(page.locator(".answer li")).to_have_count(1)
        shot("assistant")
        button("Закрыть ассистента").click()
        button("Передать оператору").click()
        page.get_by_label("Ответственный оператор").select_option("operator-b")
        button("Передать").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        button("Выйти").click()
        sign_in("operator-b")
        expect(page.locator("tbody tr .table__primary")).to_have_text(name)
        page.get_by_role("button", name="Открыть", exact=True).click()
        button("Освободить").click()
        expect(page.get_by_text("Клиент освобождён", exact=True)).to_be_visible()
        page.route("**/api/v1/workspace?*",lambda route:route.abort(), times=1)
        page.reload()
        expect(page.get_by_role("alert")).to_contain_text("Не удалось загрузить данные")
        expect(page.locator("tbody tr")).to_have_count(0)
        button("Повторить загрузку").click()
        expect(page.get_by_role("heading",name="Работа с клиентами")).to_be_visible()
        assert not errors, errors
        print(json.dumps({"login_form_to_metrics_seconds":measured,"page_errors":errors,
                          "theme_roundtrip_pixel_difference":0,"mobile_width":390},ensure_ascii=False))
        browser.close()


if __name__ == "__main__":
    main()
