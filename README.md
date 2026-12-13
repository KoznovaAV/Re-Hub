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

Для защиты используется [сборка 46f0df6](https://github.com/KoznovaAV/Re-Hub/commit/46f0df64e5dd7650c09f3e69dece082bf5d816b3). При первом запуске с новым именем проекта Docker Compose база пустая. После входа список клиентов будет пуст, пока администратор не загрузит XLSX.

Нужны Git и Docker Desktop. Откройте Docker Desktop и выполните в PowerShell.

```powershell
$demoDir = Join-Path $HOME "Re-Hub-defense"
$demoProject = "rehub-defense-clean"

if (-not (Test-Path "$demoDir\.git")) {
    git clone https://github.com/KoznovaAV/Re-Hub.git "$demoDir"
    if ($LASTEXITCODE -ne 0) { throw "Не удалось скачать Re:Hub" }
}
Set-Location "$demoDir"
git switch --detach 46f0df64e5dd7650c09f3e69dece082bf5d816b3
if ($LASTEXITCODE -ne 0) { throw "Не удалось выбрать сборку для защиты" }

$env:WEB_PORT = "3012"
$env:BACKEND_PORT = "8082"
$env:REHUB_AUTH_MODE = "session"
$env:REHUB_SECURE_COOKIE = "false"
docker compose -p $demoProject up --build -d --wait
if ($LASTEXITCODE -ne 0) { throw "Не удалось запустить Re:Hub" }

foreach ($login in @("admin", "operator-a", "operator-b")) {
    $password = Read-Host "Тестовый пароль для $login (от 12 символов ASCII)" -AsSecureString
    [System.Net.NetworkCredential]::new("", $password).Password |
        docker compose -p $demoProject exec -T backend rehub-api set-password $login
    if ($LASTEXITCODE -ne 0) { throw "Не удалось задать пароль для $login" }
}
Remove-Variable password
Start-Process "http://127.0.0.1:3012/"
```

[Открыть Re:Hub](http://127.0.0.1:3012/). Docker сохраняет данные между запусками. Для пустой базы после репетиции остановите прежний экземпляр командой `docker compose -p $demoProject down` и повторите запуск с новым значением `$demoProject`.

## Загрузка тестовых данных

В [синтетическом наборе](https://github.com/KoznovaAV/Re-Hub/tree/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8) 30 клиентов. Если вы клонировали репозиторий по инструкции выше, файлы уже лежат в папке `Re-Hub-defense\contracts\testing\h00\s1-s8`.

1. Войдите под `admin`. В разделе **«Импорт данных» → «Клиенты»** выберите [`clients.xlsx`](https://github.com/KoznovaAV/Re-Hub/blob/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8/clients.xlsx). Проверьте предпросмотр и подтвердите импорт.
2. На вкладке **«Срез»** загрузите [`snapshot_1.xlsx`](https://github.com/KoznovaAV/Re-Hub/blob/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8/snapshot_1.xlsx) с датой **29.09.2026** и подтвердите импорт. В реестре выберите III квартал 2026 года, чтобы собрать список для обзвона.
3. Для показа завершённого обзвона загрузите [`snapshot_2.xlsx`](https://github.com/KoznovaAV/Re-Hub/blob/46f0df64e5dd7650c09f3e69dece082bf5d816b3/contracts/testing/h00/s1-s8/snapshot_2.xlsx) с датой **20.10.2026**. У клиента `AAA00003` переданы все 200 документов за II квартал. Порядок назначения и завершения обзвона — в [сценарии показа](docs/scenarios/sprint5-demo.md#репетиция-и-показ).

[План Б и сценарий показа](docs/scenarios/sprint5-demo.md#репетиция-и-показ) · [Итог H‑00 · закрыта](reports/H-00-status.md) · [Документация проекта](docs/README.md) · [Задачи и команда](docs/closed-issues.md)
