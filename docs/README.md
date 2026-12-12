# Документация Re:Hub

| Тема | Где посмотреть |
|---|---|
| Локальный запуск и проверка | [README](../README.md), [сценарий показа](scenarios/sprint5-demo.md) |
| Состав MVP и бэклог | [Состояние MVP](mvp-status.md), [доска команды](https://github.com/users/KoznovaAV/projects/5/views/1) |
| Архитектура | [Компоненты и путь данных](architecture/components.md), [граница записи](architecture/ownership.md), [OpenAPI](../backend/contracts/openapi.yaml), [JSON-схемы](../contracts/) |
| XLSX, периоды и ошибки | [Контракт данных](data/ReHub_common_data_contract.md), [правила импорта](data/T-02_import_and_period_rules.md), [профиль октябрьского XLSX](data/customer-october-xlsx.md) |
| Роли и сценарии | [Роли и состояния](scenarios/roles-and-statuses.md), [сверка замечаний заказчика](scenarios/customer-comments-check.md) |
| Тесты и производительность | [QA](../reports/qa/README.md), [производительность парсера](../reports/p-tasks/performance.md), [контроль доступа](../scripts/qa/check_sessions.py) |
| Исследования и решения | [Статус H‑00](../reports/H-00-status.md), [методика замера](scenarios/user-measurements.md), [журнал решений](decisions/change-log.md), [карта гипотез](https://docs.google.com/spreadsheets/d/1gETbkHdQx-BQYldJ68EcK7wAJ8Qaq9qw/edit) |

Исходные выгрузки со строками заказчика хранятся в закрытом контуре команды. В репозитории есть синтетические файлы и агрегированные результаты проверок.
