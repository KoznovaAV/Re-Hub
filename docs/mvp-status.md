# Re:Hub — состояние MVP

Сверка от 12 декабря 2026 года. Для локального показа зафиксирован [коммит 46f0df6](https://github.com/KoznovaAV/Re-Hub/commit/46f0df64e5dd7650c09f3e69dece082bf5d816b3). Он включает ручные квоты и правки карточки и очереди операторов из [PR #123](https://github.com/KoznovaAV/Re-Hub/pull/123). Подтверждение заморозки всеми участниками команды фиксируется в [#55](https://github.com/KoznovaAV/Re-Hub/issues/55).

## Что готово

| Сценарий | Результат | Проверка |
|---|---|---|
| Импорт XLSX | Справочник, срезы по периодам, предпросмотр, CSV ошибок и явное согласие на частичную загрузку | [Q-02](../reports/qa/Q-02-import-e2e.md) |
| Реестр и список обзвона | Периоды, динамика, фильтры, CSV, общий пул и назначение выбранных клиентов | [Q-01](../reports/qa/Q-01-admin-operator.md), [Q-04](../reports/qa/Q-04-regression.md) |
| Распределение | Администратор выбирает операторов и квоты. Можно поделить поровну, вручную изменить количества или выбрать одного ответственного | [Проверка квот в браузере](../scripts/qa/check_operator_supervision.py), [PR #123](https://github.com/KoznovaAV/Re-Hub/pull/123) |
| Работа оператора | Назначение, передача, звонок, срок следующего контакта, история и завершение обзвона за период. Есть черновики писем | [Роли и состояния](scenarios/roles-and-statuses.md), [проверка в браузере](../scripts/qa/check_operator_supervision.py) |
| Работа администратора | Создание, отключение, восстановление и сброс пароля оператора, отчёт за день, претензии и санкции | [Сессии и роли](../scripts/qa/check_sessions.py), [браузерный сценарий](../scripts/qa/check_operator_supervision.py) |
| Надёжность | Проверены битый XLSX, повтор импортов, запреты по ролям, конфликт распределения и сохранение звонка после перезагрузки | [QA-отчёты](../reports/qa/README.md), [CI зафиксированной сборки](https://github.com/KoznovaAV/Re-Hub/actions/runs/48401849098) |

В обычном процессе администратор собирает срез и данные о прошлых звонках, определяет кандидатов на обзвон, операторы связываются с клиентами и фиксируют исход. В Re:Hub этот путь проходит в одной системе. Оператор видит свою очередь и историю клиента, а администратор — распределение и результаты за выбранный день. [Требования заказчика и проверка сценариев](../reports/customer-requirements.md)

## Задачи в GitHub

[Все закрытые задачи с исполнителями](closed-issues.md).

| Статус | Задачи |
|---|---|
| Готово · данные и правила | [#48](https://github.com/KoznovaAV/Re-Hub/issues/48), [#49](https://github.com/KoznovaAV/Re-Hub/issues/49), [#50](https://github.com/KoznovaAV/Re-Hub/issues/50), [#52](https://github.com/KoznovaAV/Re-Hub/issues/52), [#69](https://github.com/KoznovaAV/Re-Hub/issues/69), [#71](https://github.com/KoznovaAV/Re-Hub/issues/71) |
| Готово · код, интерфейс и проверки | [#54](https://github.com/KoznovaAV/Re-Hub/issues/54), [#56](https://github.com/KoznovaAV/Re-Hub/issues/56), [#58](https://github.com/KoznovaAV/Re-Hub/issues/58), [#59](https://github.com/KoznovaAV/Re-Hub/issues/59), [#63](https://github.com/KoznovaAV/Re-Hub/issues/63), [#64](https://github.com/KoznovaAV/Re-Hub/issues/64), [#66](https://github.com/KoznovaAV/Re-Hub/issues/66), [#74](https://github.com/KoznovaAV/Re-Hub/issues/74), [#77](https://github.com/KoznovaAV/Re-Hub/issues/77), [#78](https://github.com/KoznovaAV/Re-Hub/issues/78), [#79](https://github.com/KoznovaAV/Re-Hub/issues/79), [#80](https://github.com/KoznovaAV/Re-Hub/issues/80), [#82](https://github.com/KoznovaAV/Re-Hub/issues/82), [#83](https://github.com/KoznovaAV/Re-Hub/issues/83), [#84](https://github.com/KoznovaAV/Re-Hub/issues/84) |
| Готово · документы и решения | [#53](https://github.com/KoznovaAV/Re-Hub/issues/53), [#65](https://github.com/KoznovaAV/Re-Hub/issues/65) |
| Снято с MVP | [#67 · ИИ-помощник](https://github.com/KoznovaAV/Re-Hub/issues/67), [#86 · отдельный staging и автодеплой](https://github.com/KoznovaAV/Re-Hub/issues/86) |

### Что осталось

| Задача | Что подтвердить |
|---|---|
| [#55 · Заморозка](https://github.com/KoznovaAV/Re-Hub/issues/55) | Записать согласие команды с опубликованным составом MVP и коммитом показа. |
| [#85 · Репетиция](https://github.com/KoznovaAV/Re-Hub/issues/85) | Пройти по чек-листу на компьютере ведущего, проверить резервный сценарий. Автоматический браузерный проход уже выполнен. |
| [#51 · Эталон на рабочих данных](https://github.com/KoznovaAV/Re-Hub/issues/51) | Перед внедрением согласовать доступ к рабочей выборке и разметить её независимо. Для локального показа используется синтетический эталон. |
| [#62 · Устаревший предпросмотр](https://github.com/KoznovaAV/Re-Hub/issues/62) | Транзакционная запись и повторная проверка уже работают. Фиксация конкретной версии предпросмотра на сервере оставлена на период после MVP. |
| [#76 · Защита main](https://github.com/KoznovaAV/Re-Hub/issues/76) | CI работает. В GitHub нет правила, требующего успешного CI для слияния в main. Настройка правила остаётся отдельной задачей. |

## Границы показа и внедрения

- ИИ-помощник исключён. Для сценария отбора достаточно фильтров, срезов и истории звонков. Показ проходит локально на синтетических данных. Публичный стенд, автодеплой и интеграции заказчика отложены.
- Гипотеза H‑00 предварительно подтверждена. Технический повтор подтвердил одинаковый отбор в Calc и Re:Hub. Для окончательного вывода о времени работы нужны четыре сопоставимые пользовательские проходки и согласованный эталон. [Замеры](../reports/H-00-status.md)
- До работы на реальных данных потребуется согласовать доступ и хранение данных, рабочие роли и причины эскалации, полноту справочника и форматы выгрузок. Покрытие текущей пары файлов ниже установленного порога. [H‑10](../reports/H-10-coverage.md)

[Доска команды](https://github.com/users/KoznovaAV/projects/5/views/1) · [Репетиция](scenarios/sprint5-demo.md) · [Материалы проверки](../reports/qa/README.md)
