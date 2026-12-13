# Техническая проверка Re:Hub

[Главная репозитория](../README.md) · [Состояние MVP](mvp-status.md) · [Протоколы QA](../reports/qa/README.md)

## Запуск

Нужны Git и запущенный Docker с Compose. На Windows и macOS Compose входит в Docker Desktop. На Linux подойдёт Docker Engine с плагином Compose. [Установка Compose](https://docs.docker.com/compose/install/)

### 1. Скачать и запустить

Команды подходят для PowerShell и Bash. Они клонируют актуальный `main`.

```text
git --version
docker compose version
docker info --format '{{.ServerVersion}}'
git clone https://github.com/KoznovaAV/Re-Hub.git rehub-review
cd rehub-review
cp .env.example .env
docker compose -p rehub-review-01 config --quiet
docker compose -p rehub-review-01 up --build -d --wait
docker compose -p rehub-review-01 ps
```

Первый запуск с новым именем проекта Compose создаёт отдельный том PostgreSQL. В базе есть тестовые учётные записи, а список клиентов пуст. XLSX загружаются через веб-интерфейс.

### 2. Задать пароли

Придумайте отдельные тестовые пароли для `admin`, `operator-a` и `operator-b`. Используйте от 12 до 256 символов ASCII. Выберите команды для своего терминала.

<details>
<summary>Windows, PowerShell</summary>

```powershell
foreach ($login in @('admin', 'operator-a', 'operator-b')) {
    $password = Read-Host "Тестовый пароль для $login" -AsSecureString
    try {
        [System.Net.NetworkCredential]::new('', $password).Password |
            docker compose -p rehub-review-01 exec -T backend rehub-api set-password $login
        if ($LASTEXITCODE -ne 0) { throw "Не удалось задать пароль для $login" }
    } finally {
        Remove-Variable password
    }
}
```

</details>

<details>
<summary>macOS или Linux, Bash</summary>

```bash
for login in admin operator-a operator-b; do
    read -r -s -p "Тестовый пароль для $login: " password || break
    printf '\n'
    if ! printf '%s' "$password" | docker compose -p rehub-review-01 exec -T backend rehub-api set-password "$login"; then
        unset password
        break
    fi
    unset password
done
```

</details>

Откройте [проверку состояния](http://127.0.0.1:3012/health), затем [интерфейс Re:Hub](http://127.0.0.1:3012/). Войдите как `admin` и откройте «Клиенты». До импорта список должен быть пуст.

## Загрузка тестовых данных

Откройте «Импорт данных» под `admin`. Все три XLSX лежат в `contracts/testing/h00/s1-s8/`. [Состав набора и контрольные случаи](../contracts/testing/h00/s1-s8/manifest.json)

| Порядок | Вкладка | Файл | Дата среза |
| --- | --- | --- | --- |
| 1 | Клиенты | [clients.xlsx](../contracts/testing/h00/s1-s8/clients.xlsx) | — |
| 2 | Срез | [snapshot_1.xlsx](../contracts/testing/h00/s1-s8/snapshot_1.xlsx) | 29.09.2026 |
| 3 | Срез | [snapshot_2.xlsx](../contracts/testing/h00/s1-s8/snapshot_2.xlsx) | 20.10.2026 |

Для каждого файла проверьте предпросмотр и нажмите «Подтвердить импорт». Для уже загруженной пары «период / дата» найдите исходный импорт в журнале. Повторный файл на эту же дату отклоняется, сохранённый срез остаётся доступен. Справочник добавит 30 клиентов. Для каждого среза ожидаются 119 принятых строк и 0 ошибок. Чтобы проверить, как второй срез меняет историю, откройте карточку после первого среза и ещё раз после второго.

## Техническая проверка

1. Под `admin` откройте «Клиенты», выберите III квартал 2026 года и включите фильтр «Только кандидаты на обзвон». Выберите трёх свободных клиентов, оставив `AAA00003` для шага 3. Откройте распределение, выберите двух операторов и попробуйте квоты 1 + 1. Кнопка подтверждения недоступна. Укажите квоты 1 + 2 и подтвердите назначение.
2. Войдите как `operator-a` в отдельном профиле браузера. Откройте назначенного клиента, зафиксируйте звонок с итогом «Перенос» и укажите дату повторного звонка. После перезагрузки запись остаётся в карточке. Под `admin` откройте «Операторы» → «Работа за день» и найдите звонок за дату события.
3. Под администратором назначьте свободного `AAA00003` оператору А из списка за III квартал. Под оператором выберите II квартал в очереди «Мои клиенты», затем откройте карточку. В карточке должно быть передано 200 из 200 документов. Завершите обзвон, вернитесь в очередь кнопкой «Назад» и проверьте вкладку «Завершённые» за II квартал.
4. В копии `clients.xlsx` замените A3 на `BAD-ID`. Откройте предпросмотр под администратором и проверьте ошибку в строке 3. Отмените импорт и убедитесь, что справочник по-прежнему содержит 30 клиентов. Под оператором проверьте, что пункт «Импорт данных» отсутствует в меню.

[Протоколы QA](../reports/qa/README.md) · [CI ветки main](https://github.com/KoznovaAV/Re-Hub/actions/workflows/ci.yml?query=branch%3Amain) · [Команды тестов](../CONTRIBUTING.md#локальный-запуск-и-тесты)

### Повторный запуск и диагностика

- `docker compose -p rehub-review-01 down` остановит экземпляр и сохранит импортированные данные.
- Для повторной проверки с пустой базой остановите текущий экземпляр, выберите новое имя проекта, например `rehub-review-02`, и используйте его в командах запуска и выдачи паролей.
- `docker compose -p rehub-review-01 ps` покажет состояние контейнеров. `docker compose -p rehub-review-01 logs --tail=80` покажет последние журналы.
- Если Compose сообщает об осиротевшем контейнере предыдущей версии, повторите запуск с `--remove-orphans` для того же проекта `-p rehub-review-01`. Для независимого прогона используйте новое имя проекта.
- Если порт занят, измените `WEB_PORT` или `BACKEND_PORT` в `.env`. Опубликованный адрес виден в `docker compose ps`.

## Фиксированная сборка для защиты

Проверки повторной загрузки, сравнения внутри периода и журнала импортов описаны в [повторной проверке замечаний](../reports/qa/review-periods.md). Зафиксированный ниже коммит относится к исходному показу.

Для репетиции используйте [коммит `3af9925`](https://github.com/KoznovaAV/Re-Hub/commit/3af9925076e0934ca10c74e0e7aad00c7fe5b3d6) в отдельном клоне. Порты 3014 и 8084 позволяют запустить оба экземпляра одновременно. Откройте их в разных профилях браузера, чтобы сохранить обе сессии.

```text
git clone https://github.com/KoznovaAV/Re-Hub.git rehub-defense
cd rehub-defense
git switch --detach 3af9925076e0934ca10c74e0e7aad00c7fe5b3d6
```

Создайте файл `.env` рядом с `docker-compose.yml`.

```dotenv
WEB_PORT=3014
BACKEND_PORT=8084
REHUB_AUTH_MODE=session
REHUB_SECURE_COOKIE=false
```

```text
docker compose -p rehub-defense up --build -d --wait
docker compose -p rehub-defense ps
```

В [командах задания паролей](#2-задать-пароли) укажите проект `rehub-defense`. Затем откройте [интерфейс сборки для защиты](http://127.0.0.1:3014/) и загрузите три XLSX из этого клона. Путь к коду указывает на эквивалентную сборку после обновления истории Git. Ссылка на CI ведёт к исходному прогону проверки. [CI сборки](https://github.com/KoznovaAV/Re-Hub/actions/runs/48401849098) · [Сценарий показа](scenarios/sprint5-demo.md#репетиция-и-показ)

## Скриншоты интерфейса

Кадры в README сняты на [`ec3ac56`](https://github.com/KoznovaAV/Re-Hub/commit/ec3ac5697e341d71421853368b91abf2ea3cd738) в Microsoft Edge при размере окна 1440 × 1024 после загрузки синтетического справочника и обоих срезов. Для повторения войдите под `admin`, откройте «Главная», выберите III квартал 2026 года и переключите тему кнопкой в верхней панели. На обоих кадрах показан срез от 20.10.2026.

[Светлая тема](images/dashboard-light.webp) · [Тёмная тема](images/dashboard-dark.webp) · [Архив проверки интерфейса](../reports/qa/workspace/README.md)
