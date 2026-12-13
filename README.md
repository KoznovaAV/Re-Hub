<h1 align="center">Re:Hub</h1>

<p align="center">Рабочее пространство КЦР для обзвона по оригиналам документов</p>

<p align="center">
  <a href="https://github.com/KoznovaAV/Re-Hub/actions/workflows/ci.yml"><img height="28" alt="Статус CI" src="https://img.shields.io/github/actions/workflow/status/KoznovaAV/Re-Hub/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI&amp;labelColor=35255D&amp;logo=github&amp;logoColor=white"></a>
  <a href="frontend/"><img height="28" alt="Vue 3" src="https://img.shields.io/badge/Vue-3-237E72?style=for-the-badge&amp;labelColor=184F49&amp;logo=vuedotjs&amp;logoColor=white"></a>
  <a href="backend/"><img height="28" alt="Go 1.25" src="https://img.shields.io/badge/Go-1.25-2B6FA8?style=for-the-badge&amp;labelColor=1D456A&amp;logo=go&amp;logoColor=white"></a>
  <a href="parser-service/"><img height="28" alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-A65530?style=for-the-badge&amp;labelColor=6B3926&amp;logo=python&amp;logoColor=white"></a>
  <a href="docker-compose.yml"><img height="28" alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-6451B5?style=for-the-badge&amp;labelColor=423578&amp;logo=postgresql&amp;logoColor=white"></a>
</p>

<p align="center">
  <a href="#запуск">Запуск</a> ·
  <a href="#загрузка-тестовых-данных">Данные XLSX</a> ·
  <a href="#техническая-проверка">Приёмка</a> ·
  <a href="#архитектура">Архитектура</a>
</p>

[![Главная Re:Hub со сводкой по документам и очередью обзвона](reports/qa/workspace/sprint5-dashboard.webp)](reports/qa/workspace/README.md)

Администратор загружает справочник и срез XLSX, отбирает клиентов и распределяет обзвон. Оператор работает со своей очередью и фиксирует результат звонка. Администратор видит историю клиента и работу операторов за день.

## Запуск

**[Инструкция для Windows, macOS и Linux](docs/review.md#запуск)**

Для приёмки используйте [коммит `46f0df6`](https://github.com/KoznovaAV/Re-Hub/commit/46f0df64e5dd7650c09f3e69dece082bf5d816b3). Нужны Git и Docker Compose v2. В инструкции есть общие команды запуска и отдельные блоки задания паролей для PowerShell и Bash. Интерфейс откроется на [127.0.0.1:3012](http://127.0.0.1:3012/).

При первом запуске с новым именем проекта Compose список клиентов пуст. Проверяющий загружает синтетический набор вручную через «Импорт данных».

## Загрузка тестовых данных

В клоне файлы находятся в `contracts/testing/h00/s1-s8/`. Сначала загрузите `clients.xlsx` на вкладке «Клиенты», затем `snapshot_1.xlsx` и `snapshot_2.xlsx` на вкладке «Срез». В наборе 30 клиентов. [Файлы, даты срезов и порядок загрузки](docs/review.md#загрузка-тестовых-данных)

## Техническая проверка

| Что проверить | Ожидаемый результат |
|---|---|
| Справочник и два среза | Справочник содержит 30 клиентов. Предпросмотр показывает ошибки до сохранения. |
| Распределение и звонок | Сумма квот должна совпасть с числом выбранных клиентов. Результат звонка сохраняется после обновления страницы. |
| Роли | Список и импорт доступны администратору. Оператор работает с назначениями и общим пулом. |
| Завершение обзвона | У клиента `AAA00003` по II кварталу передано 200 из 200 документов. После завершения клиент виден во вкладке «Завершённые» за этот период. |

[Пошаговая приёмка](docs/review.md#техническая-проверка) · [QA-отчёты и автотесты](reports/qa/README.md) · [CI коммита 46f0df6](https://github.com/KoznovaAV/Re-Hub/actions/runs/48401849098)

## Архитектура

| Компонент | Назначение |
|---|---|
| [Vue 3 и Node.js](frontend/) | Интерфейс и прокси к Go API |
| [Go 1.25](backend/) | Серверные сессии, роли, правила отбора, назначения и запись импорта |
| [Python 3.12](parser-service/) | Разбор XLSX и выдача нормализованных строк по JSON-контракту |
| [PostgreSQL 16](docker-compose.yml) | Справочник, срезы, история звонков и данные сессий |

[Схема компонентов](docs/architecture/components.md) · [OpenAPI](backend/contracts/openapi.yaml) · [JSON-схемы](contracts/) · [Тесты для разработчиков](CONTRIBUTING.md#локальный-запуск-и-тесты)

## Материалы проекта

- [Состав MVP и отличия от текущего main](docs/mvp-status.md)
- [Документация](docs/README.md) и [реестр задач](docs/closed-issues.md)
- [Сценарий показа и план Б](docs/scenarios/sprint5-demo.md#репетиция-и-показ)
- [Закрытие H‑00 и исходные результаты](reports/H-00-status.md)
