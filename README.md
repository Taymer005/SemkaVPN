# SemkaVPN

## Поддержать SemkaVPN

[![Открыть Keeper для доната](assets/donation-qr.svg)](https://app.keeperwallet.com/transfer/UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx?text=SemkaVPN%20donation)

**TON / Keeper:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

Сканируй QR-код камерой Keeper или открой ссылку. Сумма не задана: её можно выбрать самостоятельно.


**SemkaVPN — открытый проект для сбора, проверки и публикации VLESS-подписки каждые 30 минут.**

## Текущий режим

Публичная панель SemkaVPN публикуется через GitHub Pages. Подключены два текстовых VLESS-фида, публичный каталог OutlineKeys (первая страница, до 40 карточек с проверкой свежести), динамический JSON-фид **[tiagorrg/vless-checker](https://github.com/tiagorrg/vless-checker)** и три VLESS-шарда **[Au1rxx/free-vpn-subscriptions](https://github.com/Au1rxx/free-vpn-subscriptions)**. Последний источник публикует отдельные Base64-шарды VLESS и manifest с временем генерации; SemkaVPN проверяет свежесть manifest и независимо проверяет конфигурации через Xray-core. Обновление SemkaVPN выполняется каждые 30 минут. Последняя опубликованная подписка также используется как источник удержания: недавно подтверждённые узлы не пропадают только потому, что генератор перестал показывать их в текущем срезе. Узлы перепроверяются в ротации; подтверждённый отказ сразу исключает узел из опубликованной подписки; после успешной повторной проверки он может вернуться. Вывод ограничен 150 узлами; сначала идут Германия, Нидерланды, Эстония, Финляндия, Польша и Казахстан, затем остальные страны. Названия формируются как `SemkaVPN - Германия #1`, `SemkaVPN - Германия #2` и так далее; нумерация начинается отдельно для каждой страны.

- Панель статуса: https://taymer005.github.io/SemkaVPN/
- JSON-статус: https://taymer005.github.io/SemkaVPN/status.json
- Репозиторий: https://github.com/Taymer005/SemkaVPN

## Что делает проект

- Собирает VLESS из настроенных feed-источников.
- Разбирает VLESS URI и Base64-подписки.
- Проверяет соединение через Xray-core — то же ядро, которое используется в Happ.
- Сохраняет недавно подтверждённые узлы между запусками, даже если они не попали в текущую очередь проверки или исчезли из свежего среза генератора.
- Сразу убирает узел из подписки после подтверждённого отказа; успешная повторная проверка возвращает его. Неопределённые ошибки инфраструктуры не считаются отказом.
- Проверяет до 260 кандидатов за запуск каждые 30 минут, включая до 220 новых узлов; работает до 12 Xray-проверок параллельно. Тайм-аут проверки одного узла — до 200 секунд.
- Отбирает до 150 уникальных узлов с успешной последней проверкой за последний час; `unknown` и ошибки последней проверки исключают узел из публикации. Дубликаты VLESS TCP/RAW, отличающиеся только неиспользуемыми `host`/`path`, объединяются. Сначала идут Германия, Нидерланды, Эстония, Финляндия, Польша и Казахстан; внутри страны сначала учитывается история успешных и неуспешных проверок, затем предпочитается VLESS TCP REALITY и меньшая задержка. Узлы с HTTP-probe выше 2000 мс не публикуются.
- Обновляет TXT и Base64 по постоянным ссылкам.
- Запускает автоматический сбор каждые 30 минут.
- Сохраняет обезличенную историю состояния; URI, UUID, адреса серверов и URL фидов не записываются в Actions Cache.
- Показывает публичную статистику и атрибуцию источников.

## Источники

| Источник | URL | Лимит | Роль |
|---|---|---:|---|
| OutlineKeys | https://outlinekeys.com/protocols/vless/ | до 40 | публичный каталог; карточки Online и не старше 2 часов, детали загружаются последовательно с паузой 150 мс; источник проверяется Xray повторно |
| 735754647/Free-Nodes | https://735754647.github.io/Free-Nodes/v2ray-raw.txt | 1000 | публичный текстовый feed |
| indelingDanil/MyAppVPN-subs | https://raw.githubusercontent.com/indelingDanil/MyAppVPN-subs/output/vless.txt | 500 | VLESS feed |
| tiagorrg/vless-checker | https://raw.githubusercontent.com/tiagorrg/vless-checker/main/docs/keys.json | 250 | динамический JSON-результат, обновляемый каждые 30 минут |
| Au1rxx/free-vpn-subscriptions | [stable VLESS shard 1](https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/stable/v2ray-base64-0001.txt), [shard 2](https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/stable/v2ray-base64-0002.txt), [shard 3](https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/stable/v2ray-base64-0003.txt) | до 6 000 записей по лимиту сбора | VLESS-only Base64; свежесть сверяется по [manifest](https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/manifest.json), затем все кандидаты повторно проверяются Xray |
| SemkaVPN previous subscription | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt | 200 | удержание и повторная проверка ранее опубликованных узлов |

Из JSON-фида берутся только обычные страновые группы полного туннеля: Baltics, Finland, Germany, Sweden, Netherlands, Poland и Other countries. Режимы white-list routing не импортируются. Поле `updated_at` у tiagorrg ограничивает возраст входного JSON 72 часами. Для Au1rxx используется поле `generated_at` из manifest с лимитом 36 часов. Для каждого Base64-шарда SemkaVPN принимает до 2000 строк VLESS; все они считаются только кандидатами, а не гарантированно доступными серверами. SemkaVPN независимо проверяет кандидатов через Xray-core и публикует только те, через которые проходит контрольный HTTPS-запрос. Снимки старше заданного срока отклоняются.

Код проекта tiagorrg/vless-checker опубликован под MIT; его README указывает исходный набор [igareck/vpn-configs-for-russia](https://github.com/igareck/vpn-configs-for-russia), который распространяется с GPL-3.0. SemkaVPN сохраняет атрибуцию обоих проектов. Фид Au1rxx ограничен manifest-возрастом 36 часов. Публикация SemkaVPN дополнительно отбрасывает узлы с измеренной задержкой выше 2000 мс. Эти лицензии не являются аудитом отдельных VPN-серверов и не доказывают, что каждый оператор сервера связан с агрегатором. Все узлы принадлежат сторонним операторам; проверка SemkaVPN подтверждает только прохождение тестового HTTPS-запроса из среды GitHub Actions. Она не доказывает доступность узла из сети или на устройстве конечного пользователя.

OutlineKeys публикует общедоступные карточки для ручного импорта; на сайте не найдено отдельного API или явного разрешения на массовую перепубликацию. SemkaVPN использует только первую страницу каталога с ограничением запросов и сохраняет атрибуцию. Если владелец сайта попросит прекратить сбор, источник должен быть отключён. Большой REALITY-feed morpheusadam отключён: в предыдущем запуске он дал слишком много кандидатов и крайне низкую долю успешных Xray-проверок. Другие кандидаты остаются выключенными, пока не прояснены условия дальнейшей публикации. Подробности и история источников: [UPSTREAMS.md](UPSTREAMS.md).

## Подписки

Постоянные ссылки:

| Формат | URL |
|---|---|
| VLESS TXT | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt |
| VLESS Base64 | https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64 |
| Статистика JSON | https://taymer005.github.io/SemkaVPN/status.json |
| Панель | https://taymer005.github.io/SemkaVPN/ |

**Для Happ добавляй именно URL SemkaVPN:**  
`https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt`

После обновления карточка должна называться **SemkaVPN - Free**. Не добавляй напрямую raw upstream URL из GitHub: такой адрес обходит сборку SemkaVPN, фильтрацию и проверку узлов, а в Happ вместо названия проекта может отображаться `raw.githubusercontent.com`.

Ссылки остаются неизменными. Содержимое меняется после успешного сбора и сверки состояния. В теле подписки передаются Happ-параметры `profile-title: SemkaVPN - Free` и `profile-update-interval: 1`. Лимит — до 150 конфигураций. В подписке они подписываются в формате `🇩🇪 SemkaVPN - Германия #1`; номера идут отдельно внутри каждой страны. Сначала публикуются Германия, Нидерланды, Эстония, Финляндия, Польша и Казахстан, затем остальные страны; внутри каждой страны узлы упорядочены по измеренной задержке. Фактическое количество зависит от результатов проверок.

## Дополнительные источники

Свой или явно разрешённый HTTPS-feed можно добавить через GitHub Actions secret `SEMKAVPN_SOURCES_JSON`. Открой **Settings → Secrets and variables → Actions**, создай secret с таким именем и добавь JSON-массив:

```json
[
  {
    "name": "my-owned-vless-feed",
    "url": "https://vpn.example.net/subscription.txt",
    "enabled": true,
    "authorized": true,
    "max_nodes": 500
  }
]
```

Замени пример адресом реального источника, которым ты владеешь либо на проверку и перепубликацию которого есть явное разрешение. Поле `authorized: true` — заявление оператора, а не автоматическая проверка прав. Приватные feed URL не добавляй в публичные YAML-файлы.

Workflow запускается каждые 30 минут по расписанию `*/30 * * * *`; GitHub может задерживать scheduled runs. Для немедленного запуска открой **Actions → SemkaVPN 30-minute refresh → Run workflow**.

## Разработка и тесты

Требуется Python 3.11+.

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# Linux/macOS: source .venv/bin/activate
pip install -e ".[dev]"
python -m compileall -q semkavpn
python -m ruff check semkavpn tests
python -m pytest
```

## Архитектура

- `semkavpn/parser.py` — разбор VLESS URI и текстовых/Base64-подписок.
- `semkavpn/collector.py` — загрузка HTTPS-источников с валидацией.
- `semkavpn/xray_checker.py` — сборка совместимых VLESS-профилей Xray-core и проверка подключения.
- `semkavpn/checker.py` — прежний адаптер sing-box, оставлен для сравнительных тестов.
- `semkavpn/state.py` — состояние, история проверок и стабильности.
- `semkavpn/pipeline.py` — сбор, проверка, отбор и генерация подписки/статистики.
- `public/` — статические файлы GitHub Pages.
- `.github/workflows/` — CI и деплой каждые 30 минут.

## Безопасность

Проверка подтверждает только успешный тестовый HTTPS-запрос из среды GitHub Actions. Это не аудит безопасности и не гарантия анонимности. Оператор публичного прокси может видеть IP-адрес клиента и метаданные соединения. Не используй неизвестные публичные серверы для паролей, платежей, банковских приложений и других чувствительных действий.


## Лицензия

MIT. См. [LICENSE](LICENSE).
