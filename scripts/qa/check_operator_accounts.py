"""Exercise account onboarding and deactivation on a disposable H-00 stack."""

import argparse
import os
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', required=True)
    parser.add_argument('--chromium')
    args = parser.parse_args()
    base = args.url.rstrip('/')
    existing_password = os.environ['QA_SESSION_PASSWORD']
    username = 'qa-' + uuid4().hex[:8]
    name = 'Вера ' + username
    temporary = 'Onboarding-' + uuid4().hex
    permanent = 'Permanent-' + uuid4().hex

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium,
                                            args=['--no-sandbox', '--no-zygote', '--disable-gpu'])
        admin, colleague, operator = (browser.new_page() for _ in range(3))
        errors = []
        for page in (admin, colleague, operator):
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(base)

        def button(page, title):
            return page.get_by_role('button', name=title, exact=True)

        def login(page, login_name, password):
            page.get_by_label('Логин', exact=True).fill(login_name)
            page.get_by_label('Пароль', exact=True).fill(password)
            button(page, 'Войти').click()

        def api(page, path, **kwargs):
            return page.request.fetch(base + '/api/v1' + path, **kwargs)

        login(admin, 'admin', existing_password)
        button(admin, 'Операторы').click()
        button(admin, 'Добавить оператора').click()
        modal = admin.get_by_role('dialog', name='Новый оператор')
        modal.get_by_label('Имя оператора').fill(name)
        modal.get_by_label('Логин').fill(username)
        modal.get_by_label('Временный пароль').fill(temporary)
        button(modal, 'Создать аккаунт').click()
        operator_row = admin.get_by_role('row').filter(has_text=name)
        expect(operator_row).to_contain_text('Ожидает смены пароля')
        duplicate = {'display_name':name, 'username':username, 'temporary_password':temporary}
        assert api(admin, '/operators', method='POST', data=duplicate).status == 409
        user_id = next(item['id'] for item in api(admin, '/operators').json()['data'] if item['username'] == username)

        login(operator, username, temporary)
        expect(operator.get_by_role('heading', name='Задайте новый пароль')).to_be_visible()
        assert api(operator, '/workspace').json()['code'] == 'PASSWORD_CHANGE_REQUIRED'
        assert api(operator, '/operators').status == 403
        operator.get_by_label('Временный пароль').fill(temporary)
        operator.get_by_label('Новый пароль').fill(permanent)
        button(operator, 'Сохранить пароль').click()
        expect(button(operator, 'Войти')).to_be_visible()
        assert api(operator, '/session').status == 401
        login(operator, username, temporary)
        expect(operator.get_by_role('alert')).to_contain_text('Неверный логин или пароль')
        login(operator, username, permanent)
        expect(operator.get_by_role('heading', name='Работа с клиентами')).to_be_visible()
        assert api(operator, '/session').json()['id'] == user_id
        assert api(operator, '/operators', method='POST', data=duplicate).status == 403
        assert api(operator, f'/operators/{user_id}/disable', method='POST').status == 403
        assert all('username' not in item and 'status' not in item for item in api(operator, '/operators').json()['data'])

        button(admin, 'Главная').click()
        button(admin, 'Настроить список обзвона').click()
        admin.get_by_label('Только кандидаты на обзвон').check()
        admin.get_by_label('Выбрать всех').check()
        admin.get_by_role('button', name='Добавить в пул', exact=False).click()
        expect(admin.get_by_text('Добавлено в пул', exact=True)).to_be_visible()
        login(colleague, 'operator-a', existing_password)
        colleague.get_by_role('tab', name='Свободные').click()
        first = colleague.locator('tbody tr').first
        client_name = first.locator('.table__primary').inner_text()
        button(first, 'Взять в работу').click()
        expect(colleague.get_by_text('Клиент в работе', exact=True)).to_be_visible()
        colleague.get_by_role('tab', name='Мои клиенты').click()
        button(colleague.get_by_role('row').filter(has_text=client_name), 'Открыть').click()
        button(colleague, 'Передать оператору').click()
        colleague.get_by_label('Ответственный оператор').select_option(label=name)
        button(colleague, 'Передать').click()
        expect(colleague.get_by_text('Клиент передан', exact=True)).to_be_visible()

        operator.reload()
        button(operator.get_by_role('row').filter(has_text=client_name), 'Открыть').click()
        button(operator, 'Зафиксировать взаимодействие').click()
        operator.get_by_label('Итог звонка').select_option('Недозвон')
        button(operator, 'Сохранить').click()
        expect(operator.get_by_role('dialog')).to_have_count(0)
        expect(operator.get_by_text('Недозвон', exact=True).first).to_be_visible()
        assigned = next(item for item in api(operator, '/workspace').json()['data'] if item['name'] == client_name)
        assert assigned['assigned_to'] == user_id
        cookie = next(item for item in operator.context.cookies() if item['name'] == 'rehub_session')['value']

        button(admin, 'Операторы').click()
        expect(operator_row).to_contain_text('Активен')
        button(operator_row, 'Отключить').click()
        button(admin, 'Подтвердить отключение').click()
        expect(operator_row).to_contain_text('Отключён')
        response = api(admin, f'/operators/{user_id}/disable', method='POST')
        assert response.ok and response.json()['returned_to_pool'] == 0
        assert api(operator, '/session', headers={'Cookie': f'rehub_session={cookie}'}).status == 401
        assert api(operator, '/session/login', method='POST', data={'username':username, 'password':permanent}).status == 401
        workspace = api(admin, '/workspace').json()
        client = next(item for item in workspace['data'] if item['id'] == assigned['id'])
        assert client['in_pool'] and not client.get('assigned_to')
        events = workspace['events'][client['id']]
        assert any(event.get('author_name') == name and event.get('result') == 'Недозвон' for event in events)
        assert [event['comment'] for event in events if 'Оператор отключён' in (event.get('comment') or '')] == ['Оператор отключён: ' + name]
        assert not errors, errors
        print('PASS: add, change temporary password, transfer, preserve calls, disable and release')
        browser.close()


if __name__ == '__main__':
    main()
