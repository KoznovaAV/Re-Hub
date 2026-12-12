"""Browser and API acceptance on a disposable database with synthetic customers."""
import os
from io import BytesIO
from uuid import uuid4

from openpyxl import Workbook, load_workbook
from playwright.sync_api import expect, sync_playwright

from run_qa import BASE, OPERATOR_1, OPERATOR_2, PERIOD, TODAY, prepare


def main():
    temp, root = prepare("QAS")
    with temp:
        files = {name: (root / name).read_bytes() for name in ("clients.xlsx", "snapshot_1.xlsx")}
        workbook = load_workbook(root / "clients.xlsx")
        workbook.active["A3"] = "=NA()"
        error_xlsx = BytesIO()
        workbook.save(error_xlsx)
    workbook = Workbook()
    workbook.active.title = "1-3 кв 25"
    historical_xlsx = BytesIO()
    workbook.save(historical_xlsx)

    password = os.environ["QA_SESSION_PASSWORD"]
    date = TODAY.isoformat()
    username = "review-" + uuid4().hex[:8]
    first_password = "Initial-" + uuid4().hex
    restored_password = "Restored-" + uuid4().hex
    final_password = "Final-" + uuid4().hex

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("QA_CHROMIUM"),
                                     args=["--no-sandbox", "--disable-gpu"])
        admin, first, second, restored = (browser.new_page() for _ in range(4))
        errors = []
        for page in (admin, first, second, restored):
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(BASE)

        def button(scope, title):
            return scope.get_by_role("button", name=title, exact=True)

        def login(page, name, secret):
            page.get_by_label("Логин").fill(name)
            page.get_by_label("Пароль").fill(secret)
            button(page, "Войти").click()

        def call(page, endpoint, expected=200, **options):
            result = page.request.fetch(BASE + "/api/v1" + endpoint, **options)
            assert result.status == expected, (endpoint, result.status, result.text())
            return result.json()

        login(admin, "admin", password)
        login(first, "operator-a", password)
        login(second, "operator-b", password)
        for page in (admin, first, second):
            expect(button(page, "Выйти")).to_be_visible(timeout=20000)

        navigation = admin.get_by_role("navigation")
        navigation.get_by_role("button", name="Импорт данных").click()
        for name, sheet in (("clients.xlsx", "Клиенты"), ("snapshot_1.xlsx", "Срез")):
            admin.get_by_role("tab", name=sheet, exact=True).click()
            if sheet == "Срез":
                admin.get_by_label("Дата среза").fill("2026-09-29")
            admin.locator('input[type="file"]').set_input_files({
                "name": name, "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "buffer": files[name],
            })
            expect(admin.get_by_text("Предпросмотр импорта", exact=True)).to_be_visible()
            button(admin, "Подтвердить импорт").click()
            expect(button(admin, "Загрузить ещё")).to_be_visible()
            button(admin, "Загрузить ещё").click()
        admin.get_by_role("tab", name="Клиенты", exact=True).click()
        for filename, file, hint in (
            ("history.xlsx", historical_xlsx, "Лист «1-3 кв 25» содержит исторические статусы"),
            ("error.xlsx", error_xlsx, "Укажите проверенное исходное значение."),
        ):
            admin.locator('input[type="file"]').set_input_files({
                "name": filename, "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "buffer": file.getvalue(),
            })
            expect(admin.get_by_text(hint, exact=False)).to_be_visible()
        expect(admin.get_by_role("cell", name="A3", exact=True)).to_be_visible()
        navigation.get_by_role("button", name="Клиенты").click()
        admin.get_by_label("Период документов").select_option(PERIOD)
        admin.get_by_label("Только кандидаты на обзвон").check()
        rows = admin.locator("tbody tr").filter(has_text="QAS")
        assert rows.count() >= 4
        codes = [rows.nth(i).locator("td").nth(1).inner_text().strip() for i in range(4)]
        for i in range(3):
            rows.nth(i).get_by_role("checkbox").check()
        button(admin, "Распределить").click()
        dialog = admin.get_by_role("dialog", name="Распределить клиентов")
        first_quota = dialog.get_by_label("Клиентов: Оператор А")
        second_quota = dialog.get_by_label("Клиентов: Оператор Б")
        first_quota.fill("1")
        second_quota.fill("1")
        for name in ("Оператор А", "Оператор Б"):
            expect(dialog.get_by_role("checkbox", name=name, exact=True)).to_be_checked()
        expect(dialog.get_by_text("Осталось распределить: 1")).to_be_visible()
        expect(button(dialog, "Подтвердить распределение")).to_be_disabled()
        second_quota.fill("2")
        expect(button(dialog, "Подтвердить распределение")).to_be_enabled()

        button(dialog, "Поровну").click()
        expect(first_quota).to_have_value("2")
        expect(second_quota).to_have_value("1")
        assert call(admin, f"/clients/{codes[0]}")["data"].get("assigned_to") is None
        first_quota.fill("1")
        expect(dialog.get_by_text("Осталось распределить: 1")).to_be_visible()
        expect(button(dialog, "Подтвердить распределение")).to_be_disabled()
        call(admin, "/pool/distribute", 422, method="POST", data={
            "ids": codes[:3], "operator_ids": [OPERATOR_1, OPERATOR_2],
            "counts": [1, 1], "period": PERIOD, "preview": False,
        })
        second_quota.fill("2")
        expect(dialog.get_by_text("Все выбранные клиенты распределены")).to_be_visible()
        button(dialog, "Подтвердить распределение").click()
        expect(admin.get_by_text("Клиенты распределены", exact=True)).to_be_visible()

        counts = {OPERATOR_1: 0, OPERATOR_2: 0}
        for code in codes[:3]:
            owner = call(admin, f"/clients/{code}")["data"]["assigned_to"]
            counts[owner] += 1
        assert list(counts.values()) == [1, 2]
        admin.get_by_label("Только кандидаты на обзвон").uncheck()
        admin.get_by_label("Ответственный").select_option(OPERATOR_1)
        expect(admin.locator("tbody tr").filter(has_text="QAS")).to_have_count(1)
        conflict = {"ids": [codes[0], codes[3]], "operator_ids": [OPERATOR_1],
                    "period": PERIOD, "preview": False}
        call(admin, "/pool/distribute", 409, method="POST", data=conflict)
        assert call(admin, f"/clients/{codes[3]}")["data"].get("assigned_to") is None
        call(first, "/pool/distribute", 403, method="POST", data=conflict)

        code = next(code for code in codes[:3] if call(admin, f"/clients/{code}")["data"]["assigned_to"] == OPERATOR_1)
        first.reload()
        row = first.get_by_role("row").filter(has_text=code)
        expect(row).to_have_count(1)
        button(row, "Открыть").click()
        button(first, "Зафиксировать взаимодействие").click()
        event = first.get_by_role("dialog", name="Зафиксировать событие")
        event.get_by_role("textbox", name="Комментарий", exact=True).fill("Проверка спринта 5")
        button(event, "Сохранить").click()
        expect(first.get_by_text("Событие добавлено", exact=True)).to_be_visible()
        first.reload()
        button(first.get_by_role("row").filter(has_text=code), "Открыть").click()
        expect(first.get_by_text("Проверка спринта 5", exact=True)).to_be_visible()
        call(first, f"/clients/{code}/events", 201, method="POST", data={
            "event_type": "call", "event_date": date, "period_code": PERIOD, "result": "Недозвон",
        })
        call(first, f"/clients/{code}/reassign", method="POST", data={"user_id": OPERATOR_2})
        call(first, f"/operators/activity?date={date}", 403)

        button(admin, "Операторы").click()
        button(admin, "Работа за день").click()
        admin.get_by_label("Дата звонка").fill(date)
        row = admin.get_by_role("row").filter(has_text="Оператор А")
        expect(row.locator("td")).to_have_text(["Оператор А", "1", "2", "1", "1", "Звонки"])
        button(row, "Звонки: Оператор А").click()
        expect(admin.get_by_role("row").filter(has_text=code)).to_have_count(2)
        button(admin.get_by_role("row").filter(has_text=code).first, "Карточка").click()
        expect(admin.get_by_text("История срезов", exact=True)).to_be_visible()
        expect(admin.locator(".client-overview").get_by_text("Работа с клиентом", exact=True)).to_be_visible()
        admin.set_viewport_size({"width": 390, "height": 844})
        assert admin.locator(".client-overview").evaluate("(el) => getComputedStyle(el).gridTemplateColumns.split(' ').length") == 1
        admin.set_viewport_size({"width": 1280, "height": 720})

        button(admin, "Претензия / санкция").click()
        action = admin.get_by_role("dialog", name="Претензия или санкция")
        expect(action.get_by_text("Клиент:", exact=False)).to_contain_text(code)
        action.get_by_label("Номер официального письма").fill("QA-2")
        button(action, "Сохранить запись").click()
        expect(admin.get_by_text("Претензия № QA-2")).to_be_visible()
        expect(admin.get_by_text("Внёс:", exact=False)).to_be_visible()

        account = call(admin, "/operators", 201, method="POST", data={
            "display_name": "Тестовый оператор", "username": username, "temporary_password": first_password,
        })
        account_id = account["id"]
        call(admin, f"/operators/{account_id}/disable", method="POST")
        call(admin, "/pool/distribute", 409, method="POST", data={
            "ids": [codes[3]], "operator_ids": [account_id], "period": PERIOD, "preview": False,
        })
        assert call(admin, f"/clients/{codes[3]}")["data"].get("assigned_to") is None
        call(first, f"/operators/{account_id}/restore", 403, method="POST",
             data={"temporary_password": restored_password})
        button(admin, "Операторы").click()
        admin.get_by_label("Статус учётной записи").select_option("disabled")
        row = admin.get_by_role("row").filter(has_text=username)
        button(row, "Восстановить").click()
        dialog = admin.get_by_role("dialog", name="Восстановить доступ")
        dialog.get_by_label("Временный пароль").fill(restored_password)
        button(dialog, "Восстановить доступ").click()
        expect(admin.get_by_text("Доступ восстановлен", exact=True)).to_be_visible()
        call(admin, f"/operators/{account_id}/restore", 409, method="POST",
             data={"temporary_password": final_password})
        call(restored, "/session/login", 401, method="POST", data={"username": username, "password": first_password})
        login(restored, username, restored_password)
        expect(restored.get_by_label("Новый пароль")).to_be_visible()
        call(restored, "/session/password", method="POST", data={
            "temporary_password": restored_password, "new_password": final_password,
        })
        call(restored, "/session/login", method="POST", data={"username": username, "password": final_password})
        assert call(restored, "/session")["id"] == account_id
        call(first, f"/operators/{OPERATOR_2}/reset-password", 403, method="POST",
             data={"temporary_password": restored_password})
        admin.get_by_label("Статус учётной записи").select_option("active")
        row = admin.get_by_role("row").filter(has_text="operator-b")
        button(row, "Сбросить пароль").click()
        dialog = admin.get_by_role("dialog", name="Сбросить пароль")
        dialog.get_by_label("Временный пароль").fill(restored_password)
        button(dialog, "Сбросить пароль").click()
        expect(admin.get_by_text("Пароль сброшен", exact=True)).to_be_visible()
        call(second, "/session", 401)
        assert call(admin, f"/clients/{code}")["data"]["assigned_to"] == OPERATOR_2
        call(second, "/session/login", method="POST", data={"username": "operator-b", "password": restored_password})
        assert call(second, "/session")["must_change_password"]
        assert not errors, errors
        browser.close()
    print("Operator supervision: browser and API checks passed")


if __name__ == "__main__":
    main()
