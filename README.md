# SemkaVPN

**SemkaVPN — открытый проект для статус-панели, CI и VLESS-конвейера сбора, проверки и публикации подписки.**

## Текущий режим

Публичная панель SemkaVPN уже публикуется через GitHub Pages, а почасовой workflow запускается через GitHub Actions. Рабочая подписка пока не активна: в текущей конфигурации нет одобренных upstream-источников. Поэтому публичные subscription-файлы намеренно пустые.

- Панель статуса: https://taymer005.github.io/SemkaVPN/
- JSON-статус: https://taymer005.github.io/SemkaVPN/status.json
- Репозиторий: https://github.com/Taymer005/SemkaVPN

## Что есть в репозитории

- Статическая адаптивная статус-панель с метриками, состоянием CI и ссылками на подписки.
- GitHub Actions для компиляции, линтинга и тестов.
- Почасовой workflow для сбора, проверки и публикации подписки через GitHub Pages.
- Парсер VLESS URI и Base64-подписок, тесты форматов и конфигураций.
- Адаптер sing-box для реальных проверок сетевого подключения.
- Проверки входящих URL на HTTPS и публичные адреса, лимиты размера и таймауты.
- Сохранение обезличенной статистики состояния в Actions Cache; URI, UUID, адреса серверов и URL фидов в cache не записываются.

## Подписки

Постоянные ссылки:

| Формат | URL |
|---|---|
| VLESS TXT | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt |
| VLESS Base64 | https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64 |
| Статистика JSON | https://taymer005.github.io/SemkaVPN/status.json |
| Панель | https://taymer005.github.io/SemkaVPN/ |

Ссылки остаются неизменными, а содержимое обновляется после успешной публикации. Не импортируйте пустую подписку как рабочий VPN-профиль.

## Подключение источника

SemkaVPN не может создать работающий удалённый VLESS-сервер из случайной строки. Он собирает уже существующие VLESS-записи, проверяет их и формирует из них подписку. Для реальной публикации нужен сервер или feed, которым вы владеете либо на использование, проверку и перепубликацию которых у вас есть явное разрешение.

Чтобы безопасно подключить feed, откройте **Settings → Secrets and variables → Actions** в GitHub и создайте repository secret с именем `SEMKAVPN_SOURCES_JSON`. Значение должно быть JSON-массивом:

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

Замените пример адресом своего HTTPS-feed. Не помещайте приватные URL и учётные данные в публичные YAML-файлы. Поле `authorized: true` — заявление оператора, а не автоматическая проверка разрешений. Подробности и ограничения: [UPSTREAMS.md](UPSTREAMS.md).

После сохранения секрета запустите **Actions → SemkaVPN hourly refresh → Run workflow** для первой проверки. Дальше расписание автоматически запускает обновление каждый час на 17-й минуте часа; GitHub может задерживать scheduled runs.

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
- `semkavpn/collector.py` — загрузка HTTPS-источников с валидацией URL.
- `semkavpn/checker.py` — преобразование поддерживаемых профилей в sing-box и проверка локального соединения.
- `semkavpn/state.py` — состояние, счётчики и история результатов.
- `semkavpn/pipeline.py` — запуск этапов и генерация JSON-статуса/подписки.
- `public/` — статические файлы GitHub Pages.
- `.github/workflows/` — CI и почасовая публикация панели и подписки.

## Безопасность

Не используй неизвестные бесплатные прокси для паролей, платежей или другой чувствительной информации. Оператор прокси может видеть IP-адрес клиента и метаданные соединения. Успешная сетевая проверка не является аудитом безопасности, не гарантирует конфиденциальность и не подтверждает доступность из любой сети.

Workflow поддерживает приватный список разрешённых источников через Actions secret `SEMKAVPN_SOURCES_JSON`. Значение доступно только шагу сбора и не записывается в публичный статус или cache. Не добавляйте чужие конфигурации без явного разрешения на их проверку и перепубликацию.

## Добровольная поддержка

**TON:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

Донат добровольный и не даёт дополнительных прав или гарантий.

## Лицензия

MIT. См. [LICENSE](LICENSE).
