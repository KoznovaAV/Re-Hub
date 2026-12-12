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
  <a href="docs/scenarios/sprint5-demo.md">Сценарий показа</a> ·
  <a href="docs/mvp-status.md">Бэклог</a> ·
  <a href="#проверка-гипотезы-h-00">Замеры H‑00</a>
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

Для локального показа зафиксирован [коммит 46f0df6](https://github.com/KoznovaAV/Re-Hub/commit/46f0df64e5dd7650c09f3e69dece082bf5d816b3). В него вошли правки по карточке и ручным квотам из [PR #123](https://github.com/KoznovaAV/Re-Hub/pull/123). В [сценарии показа](docs/scenarios/sprint5-demo.md) есть синтетические XLSX, шаги для ролей, отрицательные случаи и резервный вариант.

## Запуск

Нужны Git и Docker Desktop или Docker Engine с Compose v2. Команды Compose выполняются в той папке, где лежит `docker-compose.yml`.

```bash
git clone https://github.com/KoznovaAV/Re-Hub.git
cd Re-Hub
docker compose up --build -d --wait
docker compose ps
```

Перед первым входом задайте пароль длиной от 12 до 256 байт для `admin`, `operator-a` и `operator-b`. Подставляйте нужный логин и выбирайте разные пароли. Команда принимает пароль через stdin.

**Bash или Git Bash**

```bash
read -r -s -p 'Пароль для admin: ' account_password
printf '\n'
printf '%s' "$account_password" | docker compose exec -T backend rehub-api set-password admin
unset account_password
```

**Windows PowerShell**

```powershell
$accountPassword = Read-Host "Пароль для admin" -AsSecureString
[System.Net.NetworkCredential]::new("", $accountPassword).Password | docker compose exec -T backend rehub-api set-password admin
Remove-Variable accountPassword
```

[Открыть Re:Hub](http://127.0.0.1:3000/) · [Стенд H‑00](http://127.0.0.1:3000/study) · [Демо без входа](http://127.0.0.1:3000/pilot)

Для обновления выполните `git switch main`, `git pull --ff-only origin main` и `docker compose up --build -d --wait`. Остановка — `docker compose down`. Для подробностей по размещению см. [настройку стенда](deploy/README.md).

### Локальный показ в Windows

Если проект уже запускался в `Re-Hub-sdacha`, укажите прежнее имя проекта Compose, чтобы открыть ту же базу. В каждой команде настройки пароля для этой копии также используйте `docker compose -p rehub-sdacha exec`.

```powershell
Set-Location "$HOME\Re-Hub-sdacha"
$env:WEB_PORT = "3011"
$env:REHUB_AUTH_MODE = "session"
$env:REHUB_SECURE_COOKIE = "false"
docker compose -p rehub-sdacha up --build -d --wait
Invoke-RestMethod "http://127.0.0.1:3011/health"
```

[Открыть Re:Hub на порту 3011](http://127.0.0.1:3011/)

## Импорт файлов заказчика

Сначала загрузите справочник на вкладке «Клиенты», затем книгу с показателями на вкладке «Срез». Сверьте дату, периоды и предпросмотр. Администратор может скачать ошибки с номерами строк, исправить исходный XLSX и загрузить его повторно. Для нестандартного XLSX задайте лист и сопоставление колонок в настройках импорта.

Если клиент отсутствует в новом срезе, его текущий остаток неизвестен. Прежние значения доступны в истории карточки. Для исторических выгрузок, в которых остались только проценты и текстовые статусы, требуются исходные количества. [Поддерживаемые файлы и поля](docs/data/customer-october-xlsx.md) · [Качество исходных данных](reports/H-10-coverage.md)

## Проверка гипотезы H-00

Цель — сократить время подготовки списка обзвона минимум вдвое при точности от 80%, полноте от 90% и нуле ошибочных включений исключённых клиентов.

| Участник | Excel | Re:Hub |
|---|---:|---:|
| P01 | 36,076 с, B | 7,329 с, B |
| P02 | ≈90,5 с на таймере незавершённого прохода, B | 9,998 с, A |

Списки совпали с эталоном. Пользовательский результат предварительный: наборы и границы хронометража различались. В отдельном техническом прогоне Calc и Go API выдали ожидаемые списки на 30 и 4 000 синтетических клиентах. [Протоколы и ограничения](reports/H-00-status.md) · [Повторный технический прогон](reports/h00/sprint5-technical-rerun.md)

Для замера откройте [`/study`](http://127.0.0.1:3000/study), пройдите четыре задания и скачайте журнал. Сам стенд можно поднять из корня командой `node frontend/src/server.mjs` на Node.js 22+. Для расчёта метрик запустите `python3 scripts/evaluate-h00.py h00-journal.json` на журнале с независимо проверенным эталоном. [Порядок замера и форматы](docs/scenarios/user-measurements.md)

## Проверки

GitHub Actions запускает тесты Python, Go с PostgreSQL и фронтенда, проверяет запуск Compose, безопасность и сборку образов. [GitHub Actions](https://github.com/KoznovaAV/Re-Hub/actions/workflows/ci.yml) · [Результаты QA](reports/qa/README.md)

```bash
(cd backend && go test -p 1 ./...)
(cd parser-service && python3 -m unittest discover -s tests -v)
(cd frontend && npm ci && node --test src/*.test.mjs)
python3 -m unittest discover -s scripts/tests -v
```

Для тестов Go с базой задайте `TEST_DATABASE_URL` на отдельную тестовую PostgreSQL. Зависимости Python перечислены в [requirements-import.txt](parser-service/requirements-import.txt).

## Документация

| Раздел | Содержание |
|---|---|
| [Состав MVP и бэклог](docs/mvp-status.md) | Что закрыто, что отложено, что осталось проверить |
| [Сценарий показа](docs/scenarios/sprint5-demo.md) | Версия, датасет, последовательность действий и резерв |
| [Все документы](docs/README.md) | Архитектура, правила данных, роли, API и материалы проверок |
