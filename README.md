<h1 align="center">Re:Hub</h1>

<p align="center">Учебный MVP для обзвона по оригиналам документов в КЦР</p>

<p align="center">
  <a href="https://github.com/KoznovaAV/Re-Hub/actions/workflows/ci.yml"><img height="28" alt="Статус CI" src="https://img.shields.io/github/actions/workflow/status/KoznovaAV/Re-Hub/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI&amp;labelColor=35255D&amp;logo=github&amp;logoColor=white"></a>
  <a href="frontend/"><img height="28" alt="Vue 3" src="https://img.shields.io/badge/Vue-3-237E72?style=for-the-badge&amp;labelColor=184F49&amp;logo=vuedotjs&amp;logoColor=white"></a>
  <a href="backend/"><img height="28" alt="Go 1.25" src="https://img.shields.io/badge/Go-1.25-2B6FA8?style=for-the-badge&amp;labelColor=1D456A&amp;logo=go&amp;logoColor=white"></a>
  <a href="parser-service/"><img height="28" alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-A65530?style=for-the-badge&amp;labelColor=6B3926&amp;logo=python&amp;logoColor=white"></a>
  <a href="docker-compose.yml"><img height="28" alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-6451B5?style=for-the-badge&amp;labelColor=423578&amp;logo=postgresql&amp;logoColor=white"></a>
</p>

<p align="center">
  <a href="#быстрый-запуск">Быстрый запуск</a> ·
  <a href="#техническая-проверка">Приёмка</a> ·
  <a href="#архитектура">Архитектура</a> ·
  <a href="docs/README.md">Документация</a>
</p>

<p>Администратор загружает справочник и срезы XLSX, отбирает клиентов и распределяет обзвон. Оператор фиксирует звонки и следующий контакт в карточке. Администратор видит историю клиента и результаты работы операторов за день. Для локального показа используются синтетические XLSX.</p>

<table>
  <thead>
    <tr>
      <th width="50%" align="center">Светлая тема</th>
      <th width="50%" align="center">Тёмная тема</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="docs/images/dashboard-light.webp"><img src="docs/images/dashboard-light.webp" width="100%" alt="Главная Re:Hub в светлой теме"></a></td>
      <td><a href="docs/images/dashboard-dark.webp"><img src="docs/images/dashboard-dark.webp" width="100%" alt="Главная Re:Hub в тёмной теме"></a></td>
    </tr>
  </tbody>
</table>

## Быстрый запуск

Нужны Git и запущенный Docker с Compose. Команды подходят для PowerShell и Bash.

```text
git clone https://github.com/KoznovaAV/Re-Hub.git rehub-review
cd rehub-review
cp .env.example .env
docker compose -p rehub-review-01 up --build -d --wait
docker compose -p rehub-review-01 ps
```

1. Проверьте [состояние сервиса](http://127.0.0.1:3012/health) и [задайте тестовые пароли](docs/review.md#2-задать-пароли).
2. Откройте [Re:Hub](http://127.0.0.1:3012/) и войдите как `admin`. В новой базе реестр пуст.
3. В «Импорт данных» загрузите [справочник и два синтетических среза](docs/review.md#загрузка-тестовых-данных). Начните со справочника, затем загрузите срезы от 29.09.2026 и 20.10.2026.

Команды выше запускают актуальный `main`. Для защиты зафиксирован [коммит `3af9925`](https://github.com/KoznovaAV/Re-Hub/commit/3af9925076e0934ca10c74e0e7aad00c7fe5b3d6). [Как запустить сборку для защиты](docs/review.md#фиксированная-сборка-для-защиты)

## Техническая проверка

| Сценарий | Критерий приёмки |
| --- | --- |
| Импорт XLSX | В реестре 30 клиентов. В каждом срезе принято 119 строк, ошибок 0. |
| Распределение | Для трёх клиентов квоты 1 + 1 блокируют сохранение. Квоты 1 + 2 назначают всех троих. |
| Работа оператора | Результат звонка сохраняется после перезагрузки и виден администратору в отчёте за день. Импорт доступен администратору. |
| Завершение обзвона | У `AAA00003` по II кварталу передано 200 из 200 документов. После завершения клиент виден в очереди «Завершённые» за этот период. |

[Пошаговая приёмка](docs/review.md#техническая-проверка) · [Протоколы QA](reports/qa/README.md) · [Команды тестов](CONTRIBUTING.md#локальный-запуск-и-тесты) · [GitHub Actions](https://github.com/KoznovaAV/Re-Hub/actions/workflows/ci.yml)

## Архитектура

| Компонент | Ответственность |
| --- | --- |
| [Vue 3 и Node.js 22](frontend/) | Интерфейс администратора и оператора, прокси к Go API |
| [Go 1.25](backend/) | Серверные сессии, роли, правила отбора, назначения и подтверждение импорта |
| [Python 3.12](parser-service/) | Разбор XLSX, нормализация строк и диагностика по полям |
| [PostgreSQL 16](docker-compose.yml) | Справочник, срезы, история звонков и серверные сессии |

[Схема компонентов и путь данных](docs/architecture/components.md) · [OpenAPI](backend/contracts/openapi.yaml) · [JSON-схемы и примеры](contracts/)

## Материалы проекта

- [Состояние MVP и отличия от сборки для защиты](docs/mvp-status.md)
- [Сценарий показа и резервный план](docs/scenarios/sprint5-demo.md#репетиция-и-показ)
- [Реестр задач](docs/closed-issues.md) · [Итог H‑00](reports/H-00-status.md) · [Стенд замеров](docs/scenarios/user-measurements.md)
