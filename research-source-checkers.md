# Проверка публичных VLESS parser/checker-проектов для SemkaVPN

**Временной срез:** 22 декабря 2026 года (UTC+03:00). Проверены официальные GitHub-страницы, README, LICENSE и опубликованные feeds. Узлы не подключались, случайные сети не сканировались.

## Краткий вывод

Ни один из проверенных проектов не даёт подтверждённого разрешения перепубликовывать чужие VLESS endpoint’ы в SemkaVPN.

MIT/GPL-лицензии здесь относятся к коду и файлам репозитория. Они не подтверждают право владельца репозитория лицензировать чужие серверы, UUID, домены, IP-адреса, Reality-ключи, SNI или CDN-прокси. Поэтому все проекты ниже являются **gap** для production-каталога SemkaVPN, пока не получено отдельное разрешение от владельцев соответствующих endpoint’ов либо не подтверждена собственная инфраструктура.

Из проверенных проектов только `tiagorrg/vless-checker` и `gfpcom/free-proxy-list` публикуют реальные публичные VLESS feeds. `AmirHosseinJPL/Jpl-sub-processor` и `dark0ghost/proxy-harvest-rs` являются инструментами обработки/проверки и не публикуют собственный постоянный набор серверов.

## Сводная таблица

| Проект | Категория | Реальные серверы | Публичный feed | Проверяемый VLESS transport | Условия разрешения | Пригодность для SemkaVPN |
|---|---|---|---|---|---|---|
| [tiagorrg/vless-checker](https://github.com/tiagorrg/vless-checker) | Автоматический checker и GitHub Pages-витрина | Да, endpoint’ы берутся из внешнего `igareck/vpn-configs-for-russia`; собственность/право публикации endpoint’ов не раскрыты | Да: [keys.json](https://tiagorrg.github.io/vless-checker/keys.json), сайт [GitHub Pages](https://tiagorrg.github.io/vless-checker/) | На снимке feed: Reality `type=raw`/`type=tcp`, TLS+WebSocket `type=ws`, TLS+XHTTP `type=xhttp`; README говорит о TCP-доступности и задержке | MIT для checker-кода; отдельного разрешения на коммерческую/стороннюю перепубликацию endpoint’ов в README не указано | **Нет для прямого импорта**; годится только как технический reference после отдельного rights clearance |
| [AmirHosseinJPL/Jpl-sub-processor](https://github.com/AmirHosseinJPL/Jpl-sub-processor) | Parser/processor и генератор временных подписок на Cloudflare Worker | Собственных серверов нет; принимает URL подписки или вставленные пользователем конфиги, проверяет их с клиента | Да, но только динамический feed, созданный пользователем через `/api/create`; постоянного авторского VLESS feed нет | Парсит VLESS URI общего вида; README заявляет VLESS/VMESS/Trojan, client-side latency; transport определяется входным URI, а не проектом | MIT для кода; README не даёт разрешения на endpoint’ы, которые пользователь загружает в Worker | **Нет как источник серверов**; можно рассматривать только как собственный self-hosted parser после проверки входных прав |
| [gfpcom/free-proxy-list](https://github.com/gfpcom/free-proxy-list) | Агрегатор, нормализатор и checker публичных proxy feeds | Да, агрегирует чужие источники и валидирует доступность; владельцы endpoint’ов не установлены | Да: репозиторий заявляет protocol-specific `vless.txt` и автообновление; source URLs находятся в [sources](https://github.com/gfpcom/free-proxy-list/tree/main/sources) | Формат `vless://`; transport не гарантирован единым feed и зависит от исходной записи; README также перечисляет V2Ray/XRay | MIT только для кода репозитория; CONTRIBUTING описывает добавление URL-источников, но не содержит подтверждения согласия владельцев endpoint’ов на перепубликацию | **Нет для включения без source-by-source clearance**; технически feed существует, юридическое разрешение не подтверждено |
| [dark0ghost/proxy-harvest-rs](https://github.com/dark0ghost/proxy-harvest-rs) | Rust parser/config generator с опциональной проверкой доступности | Собственных серверов нет; CLI принимает один или несколько URL списков пользователя | Постоянного публичного server feed не заявлено; CI делает релизы инструмента, а не авторский пул endpoint’ов | Парсер заявляет VLESS Reality/TLS и WebSocket, gRPC, TCP; это поддерживаемые форматы входных URI | MIT для кода; README использует внешние sample URLs и не даёт разрешения на серверные endpoint’ы | **Нет как feed**; пригоден как библиотечный/локальный parser только с легальными входными sources |

## Детальные факты по объектам

### 1. tiagorrg/vless-checker

**Официальные материалы и даты.** GitHub-страница: <https://github.com/tiagorrg/vless-checker>. На странице указаны MIT license, default branch `main`, дата создания 14 марта 2026 года и 2 827 коммитов на момент проверки. README описывает автоматический сервис поиска рабочих VLESS-ключей и GitHub Actions каждые 30 минут. Источник данных прямо назван: <https://github.com/igareck/vpn-configs-for-russia>. Результаты сохраняются в `docs/keys.json`, который раздаётся через GitHub Pages.

**Feed и серверы.** Публичный feed: <https://tiagorrg.github.io/vless-checker/keys.json>. Его поле `updated_at` на проверенном снимке: `2026-12-21 22:57 UTC`. В feed присутствуют реальные hostname/IP, порты, UUID, Reality public key/short ID, SNI и latency. Примеры записей были прочитаны как текст JSON; подключения к указанным адресам не выполнялись. Наличие записи и заявленного latency — это факт публикации checker’ом, а не независимое подтверждение прав на endpoint.

**Transport.** На снимке присутствуют:

- Reality с `type=raw` и `type=tcp`, `security=reality`, `pbk`, `sid`, `sni`;
- TLS + WebSocket с `type=ws`, `path`, `host`, `sni`;
- TLS + XHTTP с `type=xhttp`, `path`, `mode`, `sni`.

README говорит, что checker загружает исходные ключи, фильтрует их, проверяет TCP-доступность и измеряет задержку. Это не означает полноценную проверку VLESS handshake или разрешение владельца узла.

**Лицензия и permission gap.** [LICENSE](https://github.com/tiagorrg/vless-checker/blob/main/LICENSE) — MIT, copyright `2025 tiagorrg`. Она разрешает использовать, копировать, изменять и распространять программное обеспечение с сохранением уведомления. Текст не является лицензией на endpoint’ы из `igareck/vpn-configs-for-russia` или на любые домены/IP/UUID, которые feed возвращает. README не содержит подтверждения, что каждый оператор серверов разрешил повторную публикацию в стороннем каталоге или коммерческое использование.

**Итог для SemkaVPN:** прямое включение feed или его endpoint’ов не одобрено. Возможен только вариант после получения отдельного письменного разрешения от владельцев инфраструктуры и проверки условий исходного feed.

### 2. AmirHosseinJPL/Jpl-sub-processor

**Официальные материалы и даты.** GitHub-страница: <https://github.com/AmirHosseinJPL/Jpl-sub-processor>. Страница указывает MIT license, создание 3 июня 2026 года и 12 коммитов на момент проверки. README называет проект serverless Cloudflare Worker для обработки, фильтрации, client-side ping-test и хостинга пользовательских proxy-конфигураций. Live demo: <https://amirhosseinjpl.github.io/Jpl-sub-processor/>.

**Реальные серверы и feed.** Проект не публикует собственный статический набор серверов. Пользователь передаёт `subUrl` или `rawConfigs`. Код `worker.js` загружает переданный URL, декодирует Base64 при необходимости, выделяет URI и возвращает parsed configs. После пользовательского выбора `/api/create` записывает Base64-конфигурации в Cloudflare KV с TTL и выдаёт временный `/sub/{id}`. Такой URL является пользовательским результатом обработки, а не авторским публичным feed проекта.

**Transport.** README заявляет поддержку VLESS, VMESS, Trojan и client-side latency test с порогом 700 ms. Код парсит VLESS как URL и сохраняет исходный URI. Он не фиксирует один transport и не создаёт VLESS endpoint’ы. Поэтому transport может быть `tcp`, `ws`, `grpc`, Reality или другой вариант, если он присутствовал во входной конфигурации; сам проект не подтверждает доступность или право на такой узел.

**Лицензия и permission gap.** README и [LICENSE](https://github.com/AmirHosseinJPL/Jpl-sub-processor/blob/main/LICENSE) дают MIT для кода. Публичных условий, разрешающих брать чужие subscription URLs/configs и перепубликовывать их в SemkaVPN, не указано. В README описан self-deployment и пользовательские входы, а не лицензирование endpoint’ов.

**Итог для SemkaVPN:** как источник серверов — неприменим. Как open-source parser можно использовать только для входных данных, на которые SemkaVPN уже имеет отдельное право.

### 3. gfpcom/free-proxy-list

**Официальные материалы и даты.** GitHub-страница: <https://github.com/gfpcom/free-proxy-list>. Указаны MIT license, создание 2 февраля 2025 года и 8 968 коммитов на момент проверки. README описывает автоматический агрегатор и валидатор бесплатных proxy из разных интернет-источников. В README отображён timestamp последнего обновления `2026-12-21 17:36:06 UTC` и заявлено 2 798 124 proxy суммарно.

**Feed и серверы.** README заявляет генерацию протокольных списков, включая `vless.txt`, и прямые download links на последние файлы. Реальные endpoint’ы являются агрегированными записями внешних источников. [CONTRIBUTING.md](https://github.com/gfpcom/free-proxy-list/blob/main/CONTRIBUTING.md) объясняет, что приложение читает URLs из `sources/`, принимает raw/Base64/Clash/sing-box и преобразует их в нормализованные URI. Там нет требования предъявлять подтверждение от каждого владельца proxy или endpoint’а.

**Transport.** README показывает формат `vless://uuid@...` и относит его к V2Ray/XRay. Единый transport для всего списка не задан: конкретные `type`, `security`, `path`, `sni`, Reality-параметры и прочие поля зависят от внешнего источника. Feed технически релевантен для VLESS-парсера, но его наличие не устанавливает происхождение или разрешение на коммерческую перепубликацию каждой строки.

**Лицензия и permission gap.** [LICENSE](https://github.com/gfpcom/free-proxy-list/blob/main/LICENSE) — MIT для исходного кода. README прямо предупреждает, что proxy собраны из публичных источников, и отказывается гарантировать скорость, безопасность и uptime. `CONTRIBUTING.md` приглашает добавлять новые source URLs, но это не публичная лицензия на чужую инфраструктуру. MIT проекта не переносится на содержимое внешних feeds.

**Итог для SemkaVPN:** прямой импорт запрещён в рамках этой проверки как неподтверждённый. Нужен source-by-source audit: происхождение записи, право оператора, условия коммерческого использования и право на дальнейшую публикацию.

### 4. dark0ghost/proxy-harvest-rs

**Официальные материалы и даты.** GitHub-страница: <https://github.com/dark0ghost/proxy-harvest-rs>. На странице указаны MIT license, ветка `master`, создание 12 января 2026 года и 43 коммита на момент проверки. README называет проект `Xray Config Generator`.

**Реальные серверы и feed.** CLI принимает `--url` один или несколько URL списков пользователя. Примеры используют `https://raw.githubusercontent.com/STR97/STRUGOV/refs/heads/main/STR.BYPASS` и `example.com/servers*.txt`. Это входные источники, а не серверы, принадлежащие проекту. README описывает scheduled GitHub Actions и releases с артефактами конфигурации, но не заявляет авторский постоянный публичный пул VLESS endpoint’ов.

**Transport.** Заявлены VLESS Reality с fingerprint/SNI/publicKey/shortId/spiderX, TLS с ALPN/fingerprint, а также WebSocket, gRPC и TCP. Опциональная `--check-availability` проверяет TCP connectivity перед добавлением в конфигурацию. Это проверка доступности, а не авторизация на использование.

**Лицензия и permission gap.** [LICENSE](https://github.com/dark0ghost/proxy-harvest-rs/blob/master/LICENSE) — MIT, copyright `2026 dark0ghost`. Разрешения относятся к Software и документации проекта. Они не распространяются на endpoint’ы, которые CLI получает из внешних URL.

**Итог для SemkaVPN:** не является источником разрешённых серверов. Может быть рассмотрен как локальный parser/config generator при использовании только разрешённых входных feeds.

## Связанный upstream для tiagorrg

[igareck/vpn-configs-for-russia](https://github.com/igareck/vpn-configs-for-russia) имеет GPL-3.0 на странице GitHub и публикует файлы `BLACK_VLESS_RUS.txt`, `WHITE-CIDR-RU-checked.txt` и другие подписки. README описывает коллекцию публичных, автообновляемых и автопроверяемых конфигураций, включая VLESS, а также зеркала и ссылки на raw-подписки. На проверенных страницах не найдено отдельного разрешения, адресованного SemkaVPN, на коммерческую перепубликацию чужих endpoint’ов. GPL-3.0 upstream-кода/репозитория не доказывает владение или лицензию на каждый серверный endpoint в текстовых списках.

## Решение и обязательные gaps

- **Положительный результат по легально публикуемым конфигурациям:** не установлен.
- **Технически существующие feeds:** `tiagorrg/vless-checker` и `gfpcom/free-proxy-list`.
- **Инструменты без собственного feed:** `Jpl-sub-processor` и `proxy-harvest-rs`.
- **Необходимое условие для SemkaVPN:** отдельное подтверждение прав на каждый endpoint или на чётко определённый feed, включая коммерческое использование, дальнейшую публикацию, срок действия, отзыв, обработку UUID/ключей и ответственность оператора.
- **Что не было сделано:** подключения к VLESS-узлам, активное сканирование адресов, проверка handshake, проверка владения доменами/IP и юридическое заключение по праву конкретной юрисдикции.
