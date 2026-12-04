"""Browser and API acceptance on a disposable database with synthetic customers."""
import os
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

from run_qa import Api, BASE, OPERATOR_1, OPERATOR_2, PERIOD, TODAY, import_clients, import_snapshot, prepare


def main():
    admin_api = Api()
    temp, root = prepare("QAS")
    with temp:
        import_clients(admin_api, root)
        import_snapshot(admin_api, root, "snapshot_1")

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

        admin.get_by_role("navigation").get_by_role("button", name="Клиенты").click()
        admin.get_by_label("Период документов").select_option(PERIOD)
        admin.get_by_label("Только кандидаты на обзвон").check()
        rows = admin.locator("tbody tr").filter(has_text="QAS")
        assert rows.count() >= 4
        codes = [rows.nth(i).locator("td").nth(1).inner_text().strip() for i in range(4)]
        for i in range(3):
            rows.nth(i).get_by_role("checkbox").check()
        button(admin, "Распределить").click()
        dialog = admin.get_by_role("dialog", name="Распределить клиентов")
        dialog.get_by_label("Оператор А").check()
        dialog.get_by_label("Оператор Б").check()
        button(dialog, "Предпросмотр").click()
        plan = dialog.get_by_role("list", name="Предпросмотр распределения")
        expect(plan).to_contain_text("Оператор А: 2")
        expect(plan).to_contain_text("Оператор Б: 1")
        assert call(admin, f"/clients/{codes[0]}")["data"].get("assigned_to") is None
        button(dialog, "Подтвердить распределение").click()
        expect(admin.get_by_text("Клиенты распределены", exact=True)).to_be_visible()

        counts = {OPERATOR_1: 0, OPERATOR_2: 0}
        for code in codes[:3]:
            owner = call(admin, f"/clients/{code}")["data"]["assigned_to"]
            counts[owner] += 1
        assert list(counts.values()) == [2, 1]
        admin.get_by_label("Только кандидаты на обзвон").uncheck()
        admin.get_by_label("Ответственный").select_option(OPERATOR_1)
        expect(admin.locator("tbody tr").filter(has_text="QAS")).to_have_count(2)
        conflict = {"ids": [codes[0], codes[3]], "operator_ids": [OPERATOR_1],
                    "period": PERIOD, "preview": False}
        call(admin, "/pool/distribute", 409, method="POST", data=conflict)
        assert call(admin, f"/clients/{codes[3]}")["data"].get("assigned_to") is None
        call(first, "/pool/distribute", 403, method="POST", data=conflict)

        code = next(code for code in codes[:3] if call(admin, f"/clients/{code}")["data"]["assigned_to"] == OPERATOR_1)
        for result in ("Дозвон", "Недозвон"):
            call(first, f"/clients/{code}/events", 201, method="POST", data={
                "event_type": "call", "event_date": date, "period_code": PERIOD, "result": result,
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
        assert not errors, errors
        browser.close()
    print("Operator supervision: browser and API checks passed")


if __name__ == "__main__":
    main()
