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

## Демонстрация

Откройте Re:Hub с пустой базой и загрузите [синтетический набор на 30 клиентов](contracts/testing/h00/s1-s8). Покажите, как администратор проверяет срез, отбирает клиентов и распределяет обзвон. Затем войдите как оператор, сохраните звонок и найдите его в истории.

- `clients.xlsx` — справочник. `snapshot_1.xlsx` — срез на 29.09.2026.
- `snapshot_2.xlsx` — срез на 20.10.2026. По клиенту `AAA00003` переданы все 200 документов за II квартал. За III квартал у этого же клиента осталось 12 документов из 210. На его карточке можно показать, как завершить обзвон за один квартал и продолжить за другой.

Для показа используйте [коммит 46f0df6](https://github.com/KoznovaAV/Re-Hub/commit/46f0df64e5dd7650c09f3e69dece082bf5d816b3). Команды для отдельной базы, порядок показа и план Б — в [сценарии защиты](docs/scenarios/sprint5-demo.md).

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

### Чистая база для защиты в Windows

Откройте Docker Desktop. Выполните в PowerShell. Если папка `Re-Hub-defense` уже есть, перейдите в неё и начните с `git switch`.

```powershell
Set-Location $HOME
git clone https://github.com/KoznovaAV/Re-Hub.git Re-Hub-defense
Set-Location "$HOME\Re-Hub-defense"
git switch --detach 46f0df64e5dd7650c09f3e69dece082bf5d816b3

$env:WEB_PORT = "3012"
$env:BACKEND_PORT = "8082"
$env:REHUB_AUTH_MODE = "session"
$env:REHUB_SECURE_COOKIE = "false"
docker compose -p rehub-defense-clean up --build -d --wait
Invoke-RestMethod "http://127.0.0.1:3012/health"
```

Задайте тестовые пароли как в примере выше, заменив `docker compose exec` на `docker compose -p rehub-defense-clean exec`. При первом запуске с этим именем база пуста. Для чистого прогона после репетиции выберите новое имя проекта Compose и используйте его во всех командах.

[Открыть Re:Hub](http://127.0.0.1:3012/) · [Тестовые XLSX](contracts/testing/h00/s1-s8)

## Импорт файлов заказчика

Сначала загрузите справочник на вкладке «Клиенты», затем книгу с показателями на вкладке «Срез». Сверьте дату, периоды и предпросмотр. Администратор может скачать ошибки с номерами строк, исправить исходный XLSX и загрузить его повторно. Для нестандартного XLSX задайте лист и сопоставление колонок в настройках импорта.

Если клиент отсутствует в новом срезе, его текущий остаток неизвестен. Прежние значения доступны в истории карточки. Для исторических выгрузок, в которых остались только проценты и текстовые статусы, требуются исходные количества. [Поддерживаемые файлы и поля](docs/data/customer-october-xlsx.md) · [Качество исходных данных](reports/H-10-coverage.md)

## Проверка гипотезы H-00

Цель — сократить время подготовки списка обзвона минимум вдвое при точности от 80%, полноте от 90% и нуле ошибочных включений исключённых клиентов.

| Участник | Excel | Re:Hub |
|---|---:|---:|
| P01 | 36,076 с, B | 7,329 с, B |
| P02 | ≈90,5 с на таймере незавершённого прохода, B | 9,998 с, A |

Оба участника получили нужные списки. Оценка скорости предварительная: наборы и границы таймера различались. В технической проверке Calc и Re:Hub нашли одних и тех же клиентов на наборах из 30 и 4 000 записей. [Протоколы и ограничения](reports/H-00-status.md) · [Повторный технический прогон](reports/h00/sprint5-technical-rerun.md)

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
