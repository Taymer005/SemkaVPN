# SemkaVPN: GitHub/Pages/Actions, Cloudflare Workers и бесплатная доставка HAPP-подписки

**Временной срез проверки:** 2026-12-22 (UTC/МСК близко к 02:30–02:35).  
**Группа:** GitHub Actions, GitHub Pages, Cloudflare Workers и иные бесплатные варианты доставки HAPP-подписки.  
**Методика и ограничения:** проверены официальные страницы платформ, официальная документация HAPP и публичные GitHub README/метаданные. Узлы не подключались, случайные сети не сканировались, работоспособность endpoint не проверялась. Наличие строки VLESS/URL в репозитории не доказывает право владельца репозитория на перепубликацию чужих endpoint.

## Итоговая матрица

| Вариант | Категория проекта | Реальные серверы | Публичный feed | Разрешение/условия | Проверяемый VLESS transport | Пригодность для SemkaVPN |
|---|---|---|---|---|---|---|
| GitHub repository / `raw.githubusercontent.com` | Git-хранилище и HTTP-доставка файла | Нет: GitHub хранит файл; серверы могут быть перечислены внутри feed | Да, если репозиторий публичный и URL указывает на файл | GitHub подтверждает, что public repo доступен всем; AUP запрещает незаконный контент, нарушение IP, чрезмерную автоматизацию/нагрузку и использование сервиса с целью нарушить чужие системы. Это не разрешение на публикацию чужих endpoint | По официальной Xray-документации VLESS — протокол, обычно с TLS/REALITY/другим transport security; сам raw URL лишь доставляет текст | **Условно пригодно только для собственных/разрешённых конфигураций и умеренного объёма.** Для агрегирования чужих узлов — legal gap |
| GitHub Actions artifacts | Артефакт CI после workflow | Нет; artifact — архив результата workflow, не VPN-сервер | Технически artifact можно скачать из workflow/repository, но это не стабильный публичный subscription URL без дополнительной публикации | Официальные docs описывают artifacts как обмен/хранение результатов workflow и позволяют задавать retention-days; меж-workflow download требует token/run ID. Публичного бессрочного anonymous feed-contract не подтверждено | Любой текстовый VLESS URI/список может быть собран workflow; transport не следует из Actions | **Непригодно как основной публичный feed:** retention, run-ID/token и lifecycle делают URL нестабильным. Годится только как build-stage перед Pages/raw/другим разрешённым origin |
| GitHub Pages | Статический hosting сайта/файлов из репозитория | Нет; Pages не создаёт VPN-сервер | Да: site на `owner.github.io` или project path может отдавать статический TXT/конфигурацию | Официально: Pages публикует HTML/CSS/JS из repo, включая build process. GitHub AUP всё равно применяется: нет права на нарушение IP, незаконный контент, чрезмерную автоматизацию или нагрузку. Лицензия проекта/кода не лицензирует чужие endpoint | Feed может содержать VLESS URI с TLS/REALITY/WS/gRPC/XHTTP и др., но Pages не валидирует transport | **Условно пригодно для собственного feed**, при наличии документированных прав на каждый endpoint и соблюдении AUP. Не подтверждает наличие серверов и не закрывает provenance gap |
| Cloudflare Workers | Edge Worker/API, который может отдавать или генерировать subscription text | Нет; Worker — delivery/API layer | Да, технически HTTP endpoint Worker может выдавать feed | Cloudflare Self-Serve Subscription Agreement, §2.2.1(j), прямо запрещает использовать Services “to provide a virtual private network or other similar proxy services”. Также нужны все права на Customer Content; действуют plan limits (Free: 100,000 requests/day, 10 ms CPU/request по docs) | Worker может вернуть VLESS URI любого поддерживаемого transport, но Cloudflare policy не делает это разрешённым | **Непригодно для SemkaVPN как delivery layer VPN/subscription service:** прямой policy gap, даже если Worker только проксирует/отдаёт конфигурации |
| Cloudflare Pages / Workers Static Assets | Бесплатная статическая публикация/edge assets в экосистеме Cloudflare | Нет | Технически да, статический TXT/JSON может быть публичным | Отдельного разрешения на VPN/proxy delivery не найдено; Cloudflare Self-Serve Agreement распространяет restrictions на Services, включая запрет §2.2.1(j), и требует прав на Customer Content | Файл может содержать VLESS URI, но transport не проверяется платформой | **Непригодно без письменного подтверждения Cloudflare**, поскольку запрет “VPN or other similar proxy services” применим к рассматриваемому сценарию |
| Публичные GitHub feed-проекты как source (happ-tmn, Au1rxx, igareck) | Агрегаторы/генераторы subscription-файлов, доставляемые через GitHub raw | Проекты утверждают наличие конфигураций, но не являются доказанным оператором всех endpoint; подключение не выполнялось | Да: см. конкретные raw URL ниже | README/лицензия проекта не являются разрешением владельцев узлов. Для каждого endpoint нужен provenance/permission; без него — gap | README перечисляют VLESS и варианты Reality/TLS/WS/XHTTP и другие типы; это заявленный формат, не независимая проверка | **Не использовать как SemkaVPN source по умолчанию.** Можно рассматривать только после юридической очистки источников и собственной проверки, не подключаясь в рамках этой проверки |

## Проверенные первоисточники платформ

### GitHub Pages и repositories

* GitHub Pages docs: https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages — Pages публикует статические HTML/CSS/JS из репозитория; пользовательские/организационные сайты имеют `owner.github.io`, project sites — `owner.github.io/repository`.
* GitHub repositories docs: https://docs.github.com/en/repositories/creating-and-managing-repositories/about-repositories — public repositories доступны всем в интернете; GitHub Free допускает unlimited public repositories.
* GitHub Acceptable Use Policies: https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies — запрещены unlawful content, infringement of proprietary rights, unauthorized access/disruption, excessive automated bulk activity и чрезмерная нагрузка; GitHub может ограничить hosting/удалить repo. Политика не содержит найденного нами blanket-разрешения на перепубликацию endpoint.

### GitHub Actions

* Official artifacts docs: https://docs.github.com/en/actions/using-workflows/storing-workflow-data-as-artifacts — artifacts предназначены для обмена/хранения данных workflow; `retention-days` ограничен настройками repository/org/enterprise; скачивание artifact другого workflow/repository требует token и run identifier. Поэтому artifact не следует считать постоянным anonymous subscription feed.

### Cloudflare

* Official Workers limits: https://developers.cloudflare.com/workers/platform/limits/ — Workers Free: 100,000 requests/day, 10 ms CPU/request, 50 subrequests/request; эти лимиты технические и не отменяют terms.
* Cloudflare Self-Serve Subscription Agreement: https://www.cloudflare.com/terms/ — §2.2.1(j) запрещает использовать Services “to provide a virtual private network or other similar proxy services”; §2.5.2 требует получить необходимые права/разрешения на Customer Content. На странице также указано, что обновлённые условия вступают в силу 2027-01-15; для среза 2026-12-22 применены опубликованные на странице действующие условия до этой даты.

## HAPP и VLESS: что именно доставляется

* HAPP Limited Links docs: https://docs.happ-proxy.com/getting-started/quickstart — HAPP принимает URL незашифрованной subscription, может добавить `InstallID`, ограничить число устройств и выдаёт encrypted link. Это механизм управления ссылкой HAPP, а не лицензия на содержащиеся в ней узлы.
* Xray VLESS outbound docs: https://xtls.github.io/config/outbounds/vless.html — VLESS требует transport security в обычном сценарии; документация показывает поля address/port/id/encryption/flow и описывает TLS/REALITY-сочетания. HTTP hosting/feed не является VLESS transport и не превращает hosting-платформу в VLESS-сервер.

## Проверенные публичные GitHub feed-примеры

### 1) `happ-tmn/happ-tmn-subscriptions`

URL: https://github.com/happ-tmn/happ-tmn-subscriptions  
Проверено README/метаданные: создан 2026-11-04, на странице зафиксировано обновление 2026-12-21 10:43:04 UTC. README публикует raw feeds, среди них:

* VLESS: https://raw.githubusercontent.com/happ-tmn/happ-tmn-subscriptions/main/sub/vless.txt
* VLESS Reality Vision: https://raw.githubusercontent.com/happ-tmn/happ-tmn-subscriptions/main/sub/vless/reality-vision.txt
* VLESS TLS WS: https://raw.githubusercontent.com/happ-tmn/happ-tmn-subscriptions/main/sub/vless/tls/ws.txt
* VLESS XHTTP: https://raw.githubusercontent.com/happ-tmn/happ-tmn-subscriptions/main/sub/vless/xhttp.txt

README прямо говорит, что подписка не является отдельным VPN-сервером, а собирает опубликованные конфигурации; цифры — число записей, а не число проверенных рабочих серверов. В извлечённых метаданных поле license не указано. Это **не подтверждает** разрешение владельцев endpoint на перепубликацию; legal/provenance gap. Не подключался и не проверял узлы.

### 2) `Au1rxx/free-vpn-subscriptions`

URL: https://github.com/Au1rxx/free-vpn-subscriptions  
Лицензия репозитория указана как MIT (проверено 2026-12-22). README публикует, например:

* V2Ray base64: https://github.com/Au1rxx/free-vpn-subscriptions/raw/main/output/v2ray-base64.txt
* Clash: https://github.com/Au1rxx/free-vpn-subscriptions/raw/main/output/clash.yaml
* sing-box: https://github.com/Au1rxx/free-vpn-subscriptions/raw/main/output/singbox.json

README заявляет hourly refresh, VLESS/Reality/VMess/Trojan/SS/Hysteria2 и pipeline проверки TCP/TLS/config/HTTP-over-proxy. Это заявления README, а не результат настоящего подключения в этой работе. MIT лицензирует содержимое проекта в пределах прав лицензиара; она **не доказывает право** на сторонние endpoint и не разрешает SemkaVPN автоматически перепубликовать их. Поэтому для SemkaVPN — legal/provenance gap, несмотря на техническую пригодность raw feed.

### 3) `igareck/vpn-configs-for-russia`

URL: https://github.com/igareck/vpn-configs-for-russia  
Репозиторий указывает GPL-3.0 license и содержит, среди прочего, `BLACK_VLESS_RUS.txt`, `BLACK_VLESS_RUS_mobile.txt`, `Vless-Reality-White-Lists-Rus-Mobile.txt`, а также `Export/`. Наличие файлов подтверждает публичную публикацию текстов, но не право владельцев endpoint на дальнейшую перепубликацию. GPL-3.0 относится к распространяемому коду/материалам в пределах прав автора и не является универсальной лицензией на чужие VPN-узлы. Технически может содержать VLESS/Reality entries; подключение и сканирование не выполнялись. Для SemkaVPN — gap.

## Вывод для SemkaVPN

1. **Положительный технический результат:** GitHub Pages или GitHub raw могут доставлять статический HAPP-compatible URL, если SemkaVPN публикует только собственные конфигурации либо имеет подтверждённое разрешение каждого владельца endpoint. GitHub Actions лучше использовать только для генерации/проверки артефакта, затем публиковать результат на стабильном origin.
2. **Отрицательный policy result:** Cloudflare Workers/Pages нельзя считать разрешённым бесплатным вариантом для рассматриваемого VPN/subscription-сценария без письменного исключения Cloudflare: опубликованные условия прямо запрещают предоставление VPN или similar proxy services.
3. **Ключевой legal gap:** ни MIT/GPL/отсутствие license у feed-репозитория, ни факт публичного raw URL не подтверждают согласие владельцев VLESS-серверов на SemkaVPN-перепубликацию. Публичность endpoint ≠ permission.
4. **Реальные серверы:** ни одна рассмотренная hosting-платформа не предоставляет VLESS-серверы. Feed-проекты заявляют списки узлов, но в этой проверке узлы не подключались и не сканировались; их availability не подтверждена.
5. **Не найденные/не заданные объекты:** отдельные URL проектов для “иных бесплатных вариантов” в постановке не приведены. Поэтому дополнительные провайдеры не объявляются проверенными; отсутствие URL/разрешения следует считать gap, а не положительным результатом.
