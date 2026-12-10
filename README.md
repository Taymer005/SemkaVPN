# SemkaVPN

**SemkaVPN — открытый проект для сбора, проверки и почасовой публикации VLESS-подписки.**

## Текущий режим

Публичная панель SemkaVPN публикуется через GitHub Pages. В проект добавлен один публичный VLESS-feed HiddenIO с сохранением атрибуции. Первый реальный запуск GitHub Actions должен подтвердить, что источник доступен из runner и что в нём есть узлы, проходящие sing-box. До этого нельзя считать рабочую подписку подтверждённой.

- Панель статуса: https://taymer005.github.io/SemkaVPN/
- JSON-статус: https://taymer005.github.io/SemkaVPN/status.json
- Репозиторий: https://github.com/Taymer005/SemkaVPN

## Что делает проект

- Собирает только VLESS из разрешённых feed-источников.
- Разбирает VLESS URI и Base64-подписки.
- Проверяет соединение через sing-box.
- Отбирает до 90 узлов по результатам проверки, стабильности и задержке.
- Обновляет TXT и Base64 по постоянным ссылкам.
- Запускает автоматический сбор каждый час.
- Сохраняет обезличенную историю состояния; URI, UUID, адреса серверов и URL фидов не записываются в Actions Cache.
- Показывает публичную статистику и атрибуцию источников.

## Источники

Активный источник:

| Источник | URL | Лимит |
|---|---|---:|
| HiddenIO public VLESS feed | https://hiddenio.com/sub/vless?format=raw&limit=100 | 100 |

HiddenIO разрешает автоматический доступ к публичным feeds в рамках опубликованных ограничений и запрещает перепродажу доступа без атрибуции. SemkaVPN сохраняет атрибуцию. При этом HiddenIO прямо указывает, что не управляет серверами из своего индекса и не гарантирует их работоспособность или безопасность. SemkaVPN тоже не владеет этими серверами.

Другие найденные открытые источники добавлены в `config/sources.yaml` как отключённые кандидаты. Они не будут запрашиваться и публиковаться, пока не будет ясно подтверждено разрешение на перепубликацию самих конфигураций. Подробности, ссылки и условия: [UPSTREAMS.md](UPSTREAMS.md).

## Подписки

Постоянные ссылки:

| Формат | URL |
|---|---|
| VLESS TXT | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt |
| VLESS Base64 | https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64 |
| Статистика JSON | https://taymer005.github.io/SemkaVPN/status.json |
| Панель | https://taymer005.github.io/SemkaVPN/ |

Ссылки остаются неизменными. Содержимое меняется только после успешного сбора и проверки. Лимит — до 90 конфигураций, а не гарантированные 90 рабочих серверов.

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
- `semkavpn/checker.py` — преобразование поддерживаемых профилей в sing-box и проверка подключения.
- `semkavpn/state.py` — состояние, история проверок и стабильности.
- `semkavpn/pipeline.py` — сбор, проверка, отбор и генерация подписки/статистики.
- `public/` — статические файлы GitHub Pages.
- `.github/workflows/` — CI и почасовой деплой.

## Безопасность

Проверка подтверждает только успешный тестовый HTTPS-запрос из среды GitHub Actions. Это не аудит безопасности и не гарантия анонимности. Оператор публичного прокси может видеть IP-адрес клиента и метаданные соединения. Не используй неизвестные публичные серверы для паролей, платежей, банковских приложений и других чувствительных действий.

## Добровольная поддержка

**TON:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEiC4KSx`

Донат добровольный и не даёт дополнительных прав или гарантий.

## Лицензия

MIT. См. [LICENSE](LICENSE).
