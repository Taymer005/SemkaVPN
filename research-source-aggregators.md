# Публичные VLESS-агрегаторы для SemkaVPN

**Временной срез:** 23 декабря 2026 года (UTC+03:00).  
**Вывод:** два проекта дают явные права на распространение опубликованных списков/каталога: Abc Configs (The Unlicense) и BIN Network (CC BY 4.0 с атрибуцией). Но это не равнозначно согласию владельцев самих серверов на публичное использование. У Abc Configs операторы неизвестны; BIN Network прямо исключает права на серверы из своей лицензии данных. Поэтому оба источника остаются отключёнными, пока не подтверждено право публичного доступа к самим узлам.

## Сводка

| Объект | Категория | Реальные серверы | Публичный feed | Проверяемый VLESS transport | Условия разрешения | Пригодность для SemkaVPN |
|---|---|---:|---|---|---|---|
| [igareck/vpn-configs-for-russia](https://github.com/igareck/vpn-configs-for-russia) | агрегатор и автопроверяемые подписки для РФ/white-list bypass | Да, публикуются сторонние узлы и результаты проверки | Да: `BLACK_VLESS_RUS.txt` и форматы для клиентов | VLESS; README также перечисляет Reality и клиентские экспорты | GPL-3.0 для репозитория; отдельного разрешения на перепубликацию чужих endpoint не найдено | Только как upstream для внутренней проверки и при отдельном разрешении владельцев узлов; не готов к перепубликации |
| [srgvsky/goida](https://github.com/srgvsky/goida) | fork/зеркало автоматически обновляемых коллекций | Да, агрегирует сторонние источники | Да: `githubmirror/1.txt` … `26.txt`, включая VLESS-источники | VLESS, V2Ray, Reality, Trojan, VMess, Hysteria и др. | GPL-3.0 заявлена для fork; README прямо перечисляет десятки внешних source-репозиториев, но не даёт разрешения их владельцев на SemkaVPN | Не пригоден как разрешённый источник; возможен только аудит upstream по каждому source и получение разрешений |
| [rom5n/whitelist-download](https://github.com/rom5n/whitelist-download) | локальный агрегатор VLESS-конфигов и локальный subscription server | Да, приложение объединяет сторонние конфиги; сервер по умолчанию локальный (`:55000`) | Да, локальный HTTP feed `/sub`, не публичный сервис проекта | VLESS; обработка, фильтрация и проверка через sing-box | GPL-3.0 для приложения; README называет источники `zieng2/wl`, `igareck/vpn-configs-for-russia`, `whoahaow/rjsxrd`, но не содержит разрешения этих владельцев | Не как самостоятельный public feed SemkaVPN; код можно изучать/адаптировать по GPL, endpoint требуют самостоятельного разрешения |
| `rjsxrd/whoahaow` (указан пользователем) | URL не найден | — | — | — | Запрошенный адрес не подтверждён | Gap: проверен исправленный официальный репозиторий [whoahaow/rjsxrd](https://github.com/whoahaow/rjsxrd), см. ниже |
| [whoahaow/rjsxrd](https://github.com/whoahaow/rjsxrd) | агрегатор автоматически обновляемых конфигов и white-list bypass | Да, публикует проверенные и raw сторонние узлы; обновление с VPS и GitHub Actions | Да: `bypass/bypass-all.txt`, разделённые `bypass-N.txt`, протокольные и другие файлы | VLESS и VLESS-Reality; README описывает валидацию Reality publicKey и проверку через Xray-core | MIT для репозитория; README не даёт разрешения на перепубликацию сторонних endpoint и прямо описывает внешние источники | Не разрешён для включения в SemkaVPN без owner-level разрешений на конкретные узлы |
| [Au1rxx/free-vpn-subscriptions](https://github.com/Au1rxx/free-vpn-subscriptions) | публичный feed с live health-check и HTTP-over-proxy verification | Да, README сообщает, что узлы принадлежат сторонним волонтёрам; авторы сами серверы не эксплуатируют | Да: `output/clash.yaml`, `output/singbox.json`, `output/v2ray-base64.txt`, country/protocol shards | VLESS и VLESS-Reality; также VMess, Trojan, Hysteria2 и др.; заявлены TCP/TLS/Reality handshake и sing-box/HTTP probe | MIT для кода; disclaimer говорит о third-party volunteers и публичных источниках, но не выдаёт SemkaVPN право на републикацию endpoint | Технически лучший кандидат для временного тестового upstream, юридически gap до получения разрешений владельцев узлов и проверки условий upstream |
| [rtwo2/FastNodes](https://github.com/rtwo2/FastNodes) | публичный collector с evidence-aware feeds | Да, реальные сторонние прокси; `verified` означает успешный текущий Xray round-trip, а не владение серверами | Да: `top.txt`, `verified.txt`, `protocols/vless.txt`, discovery и другие feeds в outputs branch | VLESS и множество transport/security профилей; feed отдельно классифицируется по transport | MIT для кода. `DATA-TERMS.md` (effective 2026-10-23) требует видимую атрибуцию FastNodes для substantially unmodified outputs, запрещает standalone sale raw outputs в пределах полномочий проекта и прямо говорит, что third-party rights не передаются | Только условно: нужна атрибуция FastNodes плюс разрешения upstream/endpoint owners; для простого коммерческого mirror не подходит |
| [zieng2/wl](https://github.com/zieng2/wl) | отдельная подписка для mobile white-list bypass | Да, README говорит о регулярно меняющихся рабочих серверах | Да: `vless_universal.txt`, `vless.txt`, `vless_lite.txt` и зеркала GitHub/Codeberg/GitLab | VLESS; точный transport отдельных узлов меняется по feed, endpoint не подключались и не сканировались | В README указано некоммерческое назначение и просьба применять подписку по назначению; лицензия в репозитории не обнаружена на проверенной странице, разрешение SemkaVPN отсутствует | Не пригоден для SemkaVPN без прямого разрешения автора и владельцев endpoint |
| [freeVpnMan/abc-configs-free-vpn-proxy](https://github.com/freeVpnMan/abc-configs-free-vpn-proxy) | публичный crawler VLESS и других конфигов из открытых Telegram-источников | Нет подтверждения, что автор владеет серверами; README прямо говорит о неизвестных сторонних операторах | Да: публичный README snapshot, обновляемый автоматически; mixed-protocol text, из которого SemkaVPN извлекает только VLESS | VLESS/Reality и другие протоколы; SemkaVPN требует TLS/REALITY и Xray HTTPS verification | README выпускает опубликованные конфиги и текст под The Unlicense и прямо разрешает использовать их в собственном приложении. Однако disclaimer говорит о неизвестных сторонних операторах; разрешение на распространение списка не является согласием операторов самих серверов | **Отключён** в SemkaVPN: разрешение на список подтверждено, публичный доступ к серверам — нет |
| [BIN-Network/Free-VPN-Configs](https://github.com/BIN-Network/Free-VPN-Configs) | публичный каталог подписок VLESS и Shadowsocks с NAAVI verification | В каталоге были опубликованы 18 VLESS entries в snapshot `2026-12-23T11:13:18Z`; тесты выполняются проектом-издателем | Да: `catalog/vless.txt`, описанный через `catalog/status.json` | VLESS; заявлены три live-теста через оригинальный core и срок действия до 24 часов | `DATA-LICENSE.md` разрешает копирование каталога по CC BY 4.0 с атрибуцией BIN Network, но прямо говорит, что лицензия не даёт прав на серверы и не является согласием операторов | Не подключать без отдельного подтверждения права публичного доступа к underlying servers |

## Подробные факты и юридические границы

### igareck/vpn-configs-for-russia

GitHub API подтверждает публичный нефоркованный репозиторий, созданный 13 ноября 2025 года и обновлённый 21 декабря 2026 года; GitHub определяет лицензию как GPL-3.0. В репозитории присутствуют `BLACK_VLESS_RUS.txt`, mobile-вариант, VLESS-Reality/white-list файлы и экспорты для Clash, v2rayN, v2rayNG, Streisand, Happ, V2Box и v2RayTun. README показывает публичные subscription URLs и встроенные проверки/экспорты. [1] [2]

Это подтверждает существование реальных endpoint и публичного VLESS feed, но не владение узлами проектом. GPL-3.0 из `LICENSE` разрешает распространение покрываемой программы при соблюдении условий GPL. Она не устанавливает права на сторонние данные, которые агрегатор поместил в текстовые списки. В проверенных README и LICENSE отдельного разрешения для SemkaVPN не найдено. [3]

### srgvsky/goida

GitHub API помечает `srgvsky/goida` как fork и template; дата создания — 3 февраля 2026 года, последнее изменение — 14 ноября 2026 года, лицензия указана как GPL-3.0. README описывает автоматически обновляемую коллекцию V2Ray/VLESS/Hysteria/Trojan/VMess/Reality/Shadowsocks и TXT-подписки, обновляемые каждые 9 минут. [4] [5]

README перечисляет 26 зеркал-файлов и конкретные upstream source-репозитории, включая OpenRay, 5ubscrpt10n, proxy-minging, AutoVPN, V2RayCFGDumper, openproxylist, Telegram collectors и другие. Это публичный feed реальных сторонних конфигураций. Ни README, ни GPL-3.0 проекта не подтверждают, что владельцы каждого upstream разрешили включение их endpoint в SemkaVPN. [5] [6]

### rom5n/whitelist-download

GitHub описывает проект как автоматический агрегатор VLESS-конфигов и локальный сервер подписок. README сообщает о 3800+ актуальных конфигурациях, обновлении по умолчанию каждые 15 минут, фильтрации, проверке через sing-box и локальном HTTP feed по адресу вида `http://ВАШ_IP:55000/sub/15`. В качестве входных источников README называет `zieng2/wl`, `igareck/vpn-configs-for-russia` и `whoahaow/rjsxrd`, с возможностью добавлять и удалять источники. [7]

Репозиторий имеет GPL-3.0. Текст GPL разрешает распространение покрываемой программы при условиях GPL, но не превращает собранные VLESS-конфигурации и чужие endpoint в собственность автора приложения. Публичный feed проекта по умолчанию локальный, а не официально размещённый общественный endpoint SemkaVPN. [7] [8]

### rjsxrd/whoahaow и исправленный адрес whoahaow/rjsxrd

Точный URL из задания `https://github.com/rjsxrd/whoahaow` не открылся и не дал репозиторий. Официально найденный проект — `https://github.com/whoahaow/rjsxrd`; GitHub API подтверждает публичный репозиторий, созданный 9 декабря 2025 года и обновлённый 21 декабря 2026 года, с MIT license. [9] [10]

README исправленного репозитория описывает автоматически обновляемую коллекцию V2Ray/VLESS/Trojan/VMess/Reality/Shadowsocks/Hysteria/TUIC, обновление с VPS каждый час и резервное обновление через Actions раз в два дня. Публикуются `bypass-all.txt`, разделённые файлы до 300 конфигураций и другие протокольные файлы. Для VLESS заявлены проверки `allowInsecure`, `insecure`, `security=none`, `encryption=none`, Reality publicKey и Xray-core verification. [9]

MIT-лицензия репозитория покрывает код/документацию в пределах авторских прав проекта. README не содержит отдельного разрешения на перепубликацию endpoint в стороннем VPN-продукте. Наличие raw и verified feeds не меняет этот вывод.

### Au1rxx/free-vpn-subscriptions

GitHub API подтверждает публичный репозиторий, созданный 9 апреля 2026 года и обновлённый 21 декабря 2026 года, с MIT license и GitHub Pages. README содержит прямые feeds для Clash, sing-box и v2rayN/v2rayNG. На срезе README указаны 31 079 живых узлов во всех источниках, 2 000 выбранных узлов и 690 VLESS; это данные проекта, а не независимая проверка SemkaVPN. [11] [12]

Проект заявляет TCP reachability, TLS/Reality handshake, sing-box validation и HTTP-over-proxy probe. FAQ прямо говорит, что узлы эксплуатируют сторонние волонтёры, а проект сам серверы не запускает. Disclaimer предназначает материалы для educational/personal connectivity use и требует соблюдать применимое право. Это полезное публичное условие использования, но оно не является разрешением на коммерческую перепубликацию конкретных чужих endpoint в SemkaVPN. [12]

MIT `LICENSE` разрешает использование, изменение, публикацию и распространение программного обеспечения при сохранении уведомления и текста лицензии. В нём нет передачи прав на third-party node data. [13]

### FastNodes и дополнительные public feeds

FastNodes публикует готовые feeds в outputs branch: `top.txt`, `verified.txt`, `top_discovery.txt`, `protocols/vless.txt` и другие. README различает полную текущую Xray-проверку, TLS-only сигнал и discovery-кандидатов. Он прямо указывает, что FastNodes не владеет и не управляет прокси-серверами. [14]

Особенность FastNodes — отдельный файл `DATA-TERMS.md`, действующий с 23 октября 2026 года. Он требует видимую атрибуцию при перепубликации substantially unmodified FastNodes Output, запрещает standalone sale raw outputs в пределах полномочий проекта и подчёркивает, что third-party content остаётся под своими условиями. Поэтому даже при выполнении атрибуции FastNodes не получает и не передаёт права на endpoint upstream. [15]

`zieng2/wl` — дополнительный публичный VLESS feed. README говорит, что он предназначен для обхода ограничений мобильной связи, обновляется раз в час, содержит GitHub/Codeberg/GitLab зеркала и просит использовать подписку по назначению. В проверенной странице репозитория отдельная лицензия не указана. Указание на публичность и некоммерческий характер проекта не даёт SemkaVPN права на коммерческую перепубликацию endpoint. [16]

### freeVpnMan/abc-configs-free-vpn-proxy — частичное разрешение

В README репозитория в разделе License прямо указано, что содержимое README, включая конфиги и текст, распространяется по The Unlicense и может копироваться, использоваться, изменяться и распространяться без ограничений. FAQ отдельно подтверждает, что автор разрешает коммерческое использование и включение опубликованных конфигов в собственное приложение. Это подтверждает разрешение **публикатора списка** на распространение его опубликованного snapshot. [17] [18]

Но тот же README предупреждает, что конфиги собраны из публичных Telegram-каналов, а реальные серверы принадлежат неизвестным третьим лицам. Поэтому лицензия на содержимое README не доказывает согласие владельцев серверов на публичное подключение пользователей SemkaVPN. В реестре добавлен источник со статусом `permissionGranted: true`, `publicAccessGranted: false`; до появления операторского разрешения код не делает даже HTTP-запрос к feed. [17]

### BIN-Network/Free-VPN-Configs — каталог с CC BY 4.0

В репозитории опубликованы `catalog/vless.txt` и `catalog/status.json`. На snapshot `2026-12-23T11:13:18Z` статус указывал на 40 конфигураций всего, включая 18 VLESS. README заявляет обновление каталога каждые 20 минут; политика проверки описывает только публикацию записей, у которых подтверждены права на распространение, плюс проверку через исходный сетевой core и ограниченный срок действия. [19] [20] [21]

`DATA-LICENSE.md` разрешает копировать и распространять каталог по CC BY 4.0 с атрибуцией BIN Network, но отдельно указывает, что операторы серверов — третьи лица, лицензия не даёт прав на сами серверы и не является разрешением от операторов. Поэтому это хороший источник для исследования и атрибуции опубликованных данных, но не достаточное основание включить endpoint в общий сервис SemkaVPN. [20]

### Дополнительный поиск — 24 декабря 2026

Пассивный поиск по GitHub и web-метаданным добавил следующих кандидатов. Конфигурации не загружались, узлы не проверялись.

| Источник | Подтверждённые условия | Статус SemkaVPN |
|---|---|---|
| [MatinGhanbari/v2ray-configs](https://github.com/MatinGhanbari/v2ray-configs) | MIT покрывает код; README прямо указывает, что конфигурации не покрыты MIT, издатель не может выдать разрешение, а серверы принадлежат третьим лицам [22] | **Запрещён для импорта:** оба флага разрешения остаются false |
| [Durgaa17/Raam-Public-Vless](https://github.com/Durgaa17/Raam-Public-Vless) | GitHub API указывает CC0-1.0; README ограничивает MIT/public domain оригинальным текстом и структурой, а third-party content остаётся под условиями владельцев [23] | **Отключён:** нет разрешения операторов endpoint |
| [barry-far/V2ray-Config](https://github.com/barry-far/V2ray-Config) | MIT для репозитория; README/LICENSE не содержат отдельного согласия на redistribution endpoint или публичный доступ к серверам [24] | **Отключён** до документированного grant |
| [Romaxa55/VLESS-Configs](https://github.com/Romaxa55/VLESS-Configs) | MIT для репозитория и README «Use freely», но происхождение данных и согласие операторов endpoint не подтверждены; точный feed не идентифицирован [25] | **Отключён:** недостаточно для активной проверки или публикации |
| [mehdirzfx/v2ray-sub](https://github.com/mehdirzfx/v2ray-sub) | Агрегирует ссылки из 112 публичных GitHub-репозиториев; собственных прав на upstream endpoint не подтверждено [26] | **Отключён:** требуется очистка прав для каждого source |
| [relux.works/apps/vless-tun/terms](https://relux.works/apps/vless-tun/terms/) | Условия ограничивают приложение personal/internal use и не подтверждают provision upstream subscription или public server access [28] | **Не источник feed для SemkaVPN** |
| [NiREvil/vless](https://github.com/NiREvil/vless) | Публичные subscription links помечены как непроверенные; redistribution и operator public access не подтверждены [29] | **Отключён** |
| `FreeFolksOn/abc-configs-free-vpn-proxy-list` | Web-сниппет указывает на Unlicense, но GitHub API вернул 404 на момент проверки [27] | **Неподтверждён:** не использовать |

Вывод дополнительного поиска: итоги не изменились — ни один новый кандидат не получил одновременно `permissionGranted` и `publicAccessGranted`.

## Решение для SemkaVPN

Ни один объект не получил статус «разрешено к включению» только на основании наличия GitHub, MIT/GPL или публичной subscription URL. Для Abc Configs есть подтверждение прав на распространение опубликованного snapshot, но нет разрешения операторов серверов; в коде он явно отмечен как частично разрешённый и остаётся отключённым. Для production feed SemkaVPN нужен отдельный документируемый grant от владельца проекта и, где агрегатор не владеет узлами, от владельцев endpoint либо источник с явными условиями, распространяющимися на конкретные данные. FastNodes можно рассматривать только при выполнении его DATA-TERMS и сохранении upstream-условий; остальные проекты остаются gap до такого разрешения.

Не выполнялись подключения к узлам, health checks со стороны SemkaVPN или сканирование сетей. Наличие «реальных серверов» означает только то, что сами проекты публикуют endpoint и/или сообщают о своей проверке; работоспособность и право использования отдельно не подтверждались.

## References

[1]: https://github.com/igareck/vpn-configs-for-russia "igareck/vpn-configs-for-russia GitHub repository"
[2]: https://api.github.com/repos/igareck/vpn-configs-for-russia "GitHub API metadata for igareck/vpn-configs-for-russia"
[3]: https://raw.githubusercontent.com/igareck/vpn-configs-for-russia/main/LICENSE "GPL-3.0 license in igareck/vpn-configs-for-russia"
[4]: https://github.com/srgvsky/goida "srgvsky/goida GitHub repository"
[5]: https://github.com/srgvsky/goida/blob/main/README.md "srgvsky/goida README"
[6]: https://api.github.com/repos/srgvsky/goida "GitHub API metadata for srgvsky/goida"
[7]: https://github.com/rom5n/whitelist-download "rom5n/whitelist-download README and repository"
[8]: https://raw.githubusercontent.com/rom5n/whitelist-download/main/LICENSE "GPL-3.0 license in rom5n/whitelist-download"
[9]: https://github.com/whoahaow/rjsxrd "whoahaow/rjsxrd README and repository"
[10]: https://api.github.com/repos/whoahaow/rjsxrd "GitHub API metadata for whoahaow/rjsxrd"
[11]: https://github.com/Au1rxx/free-vpn-subscriptions "Au1rxx/free-vpn-subscriptions README and repository"
[12]: https://api.github.com/repos/Au1rxx/free-vpn-subscriptions "GitHub API metadata for Au1rxx/free-vpn-subscriptions"
[13]: https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/LICENSE "MIT license in Au1rxx/free-vpn-subscriptions"
[14]: https://github.com/rtwo2/FastNodes "rtwo2/FastNodes README and feeds"
[15]: https://github.com/rtwo2/FastNodes/blob/main/DATA-TERMS.md "FastNodes generated output terms, effective 2026-10-23"
[16]: https://github.com/zieng2/wl "zieng2/wl README and public VLESS feeds"
[17]: https://github.com/freeVpnMan/abc-configs-free-vpn-proxy "Abc Configs repository README and explicit Unlicense for published config text"
[18]: https://github.com/freeVpnMan/abc-configs-free-vpn-proxy#license "Abc Configs license statement covering published configs and text"
[19]: https://github.com/BIN-Network/Free-VPN-Configs "BIN Network Free VPN Configs public catalog"
[20]: https://raw.githubusercontent.com/BIN-Network/Free-VPN-Configs/main/DATA-LICENSE.md "BIN Network catalog data license and underlying server exclusion"
[21]: https://raw.githubusercontent.com/BIN-Network/Free-VPN-Configs/main/docs/verification.md "BIN Network verification and publication policy"
[22]: https://github.com/MatinGhanbari/v2ray-configs#license-clarification "MatinGhanbari license clarification excluding third-party configurations"
[23]: https://github.com/Durgaa17/Raam-Public-Vless#license "Raam Public VLESS license and third-party content boundary"
[24]: https://github.com/barry-far/V2ray-Config "barry-far V2ray Config repository and MIT license"
[25]: https://github.com/Romaxa55/VLESS-Configs "Romaxa55 VLESS Configs repository and license"
[26]: https://github.com/mehdirzfx/v2ray-sub "mehdirzfx aggregated subscription repository"
[27]: https://api.github.com/repos/FreeFolksOn/abc-configs-free-vpn-proxy-list "GitHub API 404 for FreeFolksOn abc configs mirror"
[28]: https://relux.works/apps/vless-tun/terms/ "Relux VLESS app terms and upstream subscription boundary"
[29]: https://github.com/NiREvil/vless "NiREvil public VLESS subscription links"
