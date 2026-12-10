# SemkaVPN

## Поддержать SemkaVPN

[![Открыть Keeper для доната](assets/donation-qr.svg)](https://app.keeperwallet.com/transfer/UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx?text=SemkaVPN%20donation)

**TON / Keeper:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

Сканируй QR-код камерой Keeper или открой ссылку. Сумма не задана: её можно выбрать самостоятельно.


**SemkaVPN — открытый проект для сбора, проверки и почасовой публикации VLESS-подписки.**

## Текущий режим

Публичная панель SemkaVPN публикуется через GitHub Pages. В проект подключены три публичных фида: **735754647/Free-Nodes**, **indelingDanil/MyAppVPN-subs** и **morpheusadam/v2ray-config REALITY**. Сборщик оставляет только VLESS, проверяет найденные записи через Xray-core, как и Happ и публикует до 90 успешных конфигураций. Названия формируются как `SemkaVPN - Германия #1`, `SemkaVPN - Германия #2` и так далее; нумерация начинается отдельно для каждой страны.

- Панель статуса: https://taymer005.github.io/SemkaVPN/
- JSON-статус: https://taymer005.github.io/SemkaVPN/status.json
- Репозиторий: https://github.com/Taymer005/SemkaVPN

## Что делает проект

- Собирает VLESS из настроенных feed-источников.
- Разбирает VLESS URI и Base64-подписки.
- Проверяет соединение через Xray-core — то же ядро, на котором основан Happ. В публикацию попадают только узлы, успешно прошедшие проверку в текущем запуске.
- Отбирает до 90 узлов по успешным проверкам Xray-core и задержке; список сортируется от меньшего измеренного пинга к большему.
- Обновляет TXT и Base64 по постоянным ссылкам.
- Запускает автоматический сбор каждый час.
- Сохраняет обезличенную историю состояния; URI, UUID, адреса серверов и URL фидов не записываются в Actions Cache.
- Показывает публичную статистику и атрибуцию источников.

## Источники

Активный источник:

| Источник | URL | Лимит |
|---|---|---:|
| 735754647/Free-Nodes | https://735754647.github.io/Free-Nodes/v2ray-raw.txt | 1000 |
| indelingDanil/MyAppVPN-subs | https://raw.githubusercontent.com/indelingDanil/MyAppVPN-subs/output/vless.txt | 500 |\n| morpheusadam/v2ray-config REALITY | https://raw.githubusercontent.com/morpheusadam/v2ray-config/main/subs/bundles/reality.txt | 10000 |

Исходный репозиторий включает MIT-лицензию. Его опубликованный raw-feed содержит несколько протоколов; SemkaVPN оставляет только VLESS. Атрибуция источника сохраняется в панели и документации. Сами серверы принадлежат сторонним операторам, не SemkaVPN и не обязательно владельцу агрегатора.

Все три активных upstream-репозитория содержат MIT-лицензии; ссылки на издателей сохраняются в документации. Сами серверы принадлежат сторонним операторам, поэтому проверка соединения не является аудитом их безопасности или гарантией приватности. Новый REALITY-feed содержит более 11 тысяч строк VLESS на стороне источника; SemkaVPN ограничивает импорт 10 000 записями за запуск и проверяет до 360 кандидатов за час. Дополнительные кандидаты `mehrtat/vless-collector`, `dfantomasd/MyVPN-subscription` и `splatedk-web/vless-splate-configs-country` проверены по свежести и формату, но оставлены отключёнными до прояснения условий перепубликации. HiddenIO временно недоступен из GitHub Actions (`Connection refused`). Подробности и ссылки: [UPSTREAMS.md](UPSTREAMS.md).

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

Ссылки остаются неизменными. Содержимое меняется только после успешного сбора и проверки. В теле подписки передаются Happ-параметры `profile-title: SemkaVPN - Free` и `profile-update-interval: 1`. Лимит — до 90 конфигураций. В подписке они подписываются в формате `🇩🇪 SemkaVPN - Германия #1`; номера идут отдельно внутри каждой страны. Список упорядочен по измеренной задержке. Фактическое количество зависит от результатов проверок.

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

Почасовой workflow запускается на 17-й минуте часа; GitHub может задерживать scheduled runs. Для немедленного запуска открой **Actions → SemkaVPN hourly refresh → Run workflow**.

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
- `.github/workflows/` — CI и почасовой деплой.

## Безопасность

Проверка подтверждает только успешный тестовый HTTPS-запрос из среды GitHub Actions. Это не аудит безопасности и не гарантия анонимности. Оператор публичного прокси может видеть IP-адрес клиента и метаданные соединения. Не используй неизвестные публичные серверы для паролей, платежей, банковских приложений и других чувствительных действий.


## Лицензия

MIT. См. [LICENSE](LICENSE).
