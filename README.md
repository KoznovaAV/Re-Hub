<h1 align="center">Re:Hub</h1>

<p align="center">
  Re:Hub помогает команде КЦР собрать список обзвона по оригиналам документов,<br>
  распределить клиентов и сохранить результаты звонков.
</p>

<p align="center">
  <a href="https://github.com/KoznovaAV/Re-Hub/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/KoznovaAV/Re-Hub/ci.yml?branch=main&amp;style=for-the-badge&amp;logo=github&amp;label=CI&amp;labelColor=6748BD&amp;logoColor=white"></a>
  <a href="frontend/"><img alt="Vue 3" src="https://img.shields.io/badge/Vue-3-236A57?style=for-the-badge&amp;labelColor=158466&amp;logo=vuedotjs&amp;logoColor=white"></a>
  <a href="backend/"><img alt="Go 1.25" src="https://img.shields.io/badge/Go-1.25-106382?style=for-the-badge&amp;labelColor=187993&amp;logo=go&amp;logoColor=white"></a>
  <a href="parser-service/"><img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-8E441B?style=for-the-badge&amp;labelColor=AB541F&amp;logo=python&amp;logoColor=white"></a>
  <a href="docker-compose.yml"><img alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-3E4991?style=for-the-badge&amp;labelColor=515DB5&amp;logo=postgresql&amp;logoColor=white"></a>
</p>

<p align="center">
  <a href="#запуск">Запуск</a> ·
  <a href="#загрузка-тестовых-данных">Тестовые данные</a> ·
  <a href="#техническая-проверка">Техническая проверка</a> ·
  <a href="docs/scenarios/sprint5-demo.md#репетиция-и-показ">Сценарий показа и план Б</a>
</p>

<p align="center">
  <a href="reports/qa/workspace/sprint5-dashboard.webp"><img src="reports/qa/workspace/sprint5-dashboard.webp" width="48%" alt="Главная Re:Hub в светлой теме"></a>
  <a href="reports/qa/workspace/sprint5-dashboard-dark.webp"><img src="reports/qa/workspace/sprint5-dashboard-dark.webp" width="48%" alt="Главная Re:Hub в тёмной теме"></a>
</p>

<p align="center"><sub>Светлая и тёмная темы на одном синтетическом наборе. Нажмите на скриншот, чтобы увеличить.</sub></p>

## Что умеет Re:Hub

| Администратор | Оператор |
|---|---|
| Загружает справочник и срез XLSX, проверяет их перед сохранением. | Берёт клиента из общего пула или работает с назначенными. |
| Выбирает период и фильтры, выгружает список CSV и распределяет клиентов. Квоты можно задать поровну или вручную, в том числе назначить выбранных клиентов одному оператору. | Фиксирует звонок, договорённость и дату следующего контакта. При подтверждённом нулевом остатке завершает обзвон за период. |
| Просматривает работу за день, управляет аккаунтами операторов, ведёт претензии и санкции. | Просматривает историю срезов и взаимодействий, передаёт клиента коллеге, готовит письмо по шаблону и отмечает отправку. |

## Запуск

Инструкция подходит для Windows, macOS и Linux. Для проверки используется [коммит 46f0df6](https://github.com/KoznovaAV/Re-Hub/commit/46f0df64e5dd7650c09f3e69dece082bf5d816b3). Нужны Git, запущенный Docker и Compose v2. На Windows и macOS Compose входит в Docker Desktop. На Linux подойдёт Docker Engine с плагином Compose. [Установка Compose](https://docs.docker.com/compose/install/)

### 1. Скачать и запустить

Откройте терминал в любой удобной папке. Эти команды одинаковы для PowerShell и Bash.

```text
git --version
docker compose version
docker info --format '{{.ServerVersion}}'
git clone https://github.com/KoznovaAV/Re-Hub.git rehub-review
cd rehub-review
git switch --detach 46f0df64e5dd7650c09f3e69dece082bf5d816b3
```

Создайте текстовый файл `.env` рядом с `docker-compose.yml` и вставьте четыре строки. На Windows проверьте, что имя файла заканчивается на `.env`.

```dotenv
WEB_PORT=3012
BACKEND_PORT=8082
REHUB_AUTH_MODE=session
REHUB_SECURE_COOKIE=false
```

```text
docker compose -p rehub-review-01 up --build -d --wait
docker compose -p rehub-review-01 ps
```

Первый запуск с новым именем проекта Compose создаёт отдельный том PostgreSQL. В базе есть тестовые учётные записи, а список клиентов пуст. XLSX загружаются вручную через веб-интерфейс.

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

Если открыт другой терминальный интерпретатор, сначала выполните `bash`.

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

Откройте «Импорт данных» под `admin`. Все три XLSX уже есть в клоне, в каталоге `contracts/testing/h00/s1-s8/`. Их можно скачать и отдельно. [Синтетический набор](https://github.com/KoznovaAV/Re-Hub/tree/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8)

| Порядок | Вкладка | Файл | Дата среза |
|---|---|---|---|
| 1 | Клиенты | [clients.xlsx](https://github.com/KoznovaAV/Re-Hub/blob/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8/clients.xlsx) | — |
| 2 | Срез | [snapshot_1.xlsx](https://github.com/KoznovaAV/Re-Hub/blob/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8/snapshot_1.xlsx) | 29.09.2026 |
| 3 | Срез | [snapshot_2.xlsx](https://github.com/KoznovaAV/Re-Hub/blob/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8/snapshot_2.xlsx) | 20.10.2026 |

В каждом случае проверьте предпросмотр и нажмите «Подтвердить импорт». Справочник добавит 30 клиентов. Чтобы проверить, как второй срез меняет историю, сначала откройте карточку после первого среза, а затем загрузите второй. [Состав и контрольные случаи набора](contracts/testing/h00/s1-s8/manifest.json)

## Техническая проверка

1. Под `admin` откройте «Клиенты», выберите III квартал 2026 года и отфильтруйте кандидатов на обзвон. Выберите трёх свободных клиентов, оставив `AAA00003` для шага 3. Откройте распределение и укажите двух операторов. Попробуйте сумму квот 2: сохранение должно быть недоступно. Укажите квоты 1 и 2. Сохраните назначение.
2. Войдите как `operator-a` в отдельном профиле браузера. Откройте назначенного клиента, сохраните звонок с датой следующего контакта и обновите страницу. Запись должна остаться в карточке. Под `admin` найдите звонок в «Операторы» → «Работа за день».
3. После второго среза назначьте свободного `AAA00003` оператору А из списка за III квартал. Под оператором выберите II квартал. В карточке должно быть передано 200 из 200 документов. Завершите обзвон и проверьте вкладку «Завершённые».
4. Проверьте два отказа. Оператору недоступен раздел импорта. Если в копии `clients.xlsx` поставить `=NA()` в A3, предпросмотр должен показать ошибку, а до подтверждения справочник не должен измениться.

[Полный сценарий показа](docs/scenarios/sprint5-demo.md#репетиция-и-показ) · [Протоколы QA](reports/qa/README.md) · [CI проверяемого коммита](https://github.com/KoznovaAV/Re-Hub/actions/runs/48401849098)

### Повторный запуск и диагностика

- Команда `docker compose -p rehub-review-01 down` остановит экземпляр и сохранит импортированные данные.
- Для повторной проверки с пустой базой остановите текущий экземпляр, выберите новое имя проекта, например `rehub-review-02`, и используйте его в командах запуска и выдачи паролей.
- Состояние и ошибки запуска можно посмотреть командами `docker compose -p rehub-review-01 ps` и `docker compose -p rehub-review-01 logs --tail=80`.
- Если порт занят, измените `WEB_PORT` или `BACKEND_PORT` в `.env`. Опубликованный адрес виден в `docker compose ps`. Используйте этот адрес в браузере.

[План Б и сценарий показа](docs/scenarios/sprint5-demo.md#репетиция-и-показ) · [Итог H‑00 · закрыта](reports/H-00-status.md) · [Документация проекта](docs/README.md) · [Задачи и команда](docs/closed-issues.md)
