# Документация Re:Hub

| Тема | Где посмотреть |
|---|---|
| Локальный запуск и проверка | [запуск на Windows, macOS и Linux](../README.md#запуск), [техническая проверка](../README.md#техническая-проверка), [сценарий показа](scenarios/sprint5-demo.md) |
| Состав MVP и бэклог | [Состояние MVP](mvp-status.md), [закрытые задачи и исполнители](closed-issues.md) |
| Архитектура | [Компоненты и путь данных](architecture/components.md), [граница записи](architecture/ownership.md), [OpenAPI](../backend/contracts/openapi.yaml), [JSON-схемы](../contracts/) |
| XLSX, периоды и ошибки | [Контракт данных](data/ReHub_common_data_contract.md), [правила импорта](data/T-02_import_and_period_rules.md), [профиль октябрьского XLSX](data/customer-october-xlsx.md) |
| Роли и сценарии | [Роли и состояния](scenarios/roles-and-statuses.md), [сверка замечаний заказчика](scenarios/customer-comments-check.md) |
| Тесты и производительность | [QA](../reports/qa/README.md), [производительность парсера](../reports/p-tasks/performance.md), [контроль доступа](../scripts/qa/check_sessions.py) |
| Исследования и решения | [Итог H‑00](../reports/H-00-status.md), [методика замера](scenarios/user-measurements.md), [журнал решений](decisions/change-log.md), [результаты проверок гипотез](../reports/sprint-evidence.md) |

Исходные выгрузки со строками заказчика хранятся в закрытом контуре команды. В репозитории есть синтетические файлы и агрегированные результаты проверок.
