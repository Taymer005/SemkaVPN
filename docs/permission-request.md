# Запрос официального разрешения для SemkaVPN

Дата подготовки: 22 декабря 2026 года.

SemkaVPN не отправлял запросы владельцам источников автоматически и не включал их конфигурации. Ниже подготовлен текст для ручного обращения через официальный issue/contact канал проекта.

## Что нужно подтвердить владельцу источника

Нужно получить явное подтверждение, что SemkaVPN может:

1. автоматически получать только VLESS-конфигурации из указанного публичного feed;
2. выполнять автоматическую проверку через Xray и HTTPS probe;
3. удалять нерабочие и дубликаты, а также исключать страны из denylist;
4. включать прошедшие проверку VLESS-конфигурации в публичную HAPP-compatible подписку SemkaVPN;
5. обновлять такую подписку примерно каждый час;
6. указывать атрибуцию источника, сохранять provenance и публиковать ссылку на исходный feed;
7. использовать данные без продажи и без выдачи чужих серверов за собственную инфраструктуру SemkaVPN.

Отдельно нужно спросить, распространяется ли разрешение на конкретные сторонние endpoint, которые сам источник агрегирует. Разрешение на код репозитория или на собственный feed не всегда распространяется на владельцев отдельных IP, доменов, UUID и Reality-ключей.

## Английский текст запроса

> Hello. I maintain the open-source VLESS-only SemkaVPN control plane: https://github.com/Taymer005/SemkaVPN
>
> We would like to use only the VLESS entries from your public feed at [FEED URL]. SemkaVPN would fetch the feed automatically, keep only VLESS entries, run independent Xray + HTTPS tunnel checks, deduplicate and remove failed entries, exclude configured regions, and publish a HAPP-compatible subscription.
>
> Could you please confirm in writing whether this is permitted under your current terms, including automatic retrieval, independent testing, filtering, hourly refresh, and public redistribution of the resulting VLESS subscription? We will keep source attribution, provenance, and a link to your project, will not sell raw lists, will not claim ownership of third-party servers, and will not publish non-VLESS protocols.
>
> Please also clarify whether your permission covers the third-party endpoints aggregated by your project, or whether separate upstream permission is required for those endpoints. If attribution wording, rate limits, cache rules, takedown contact, or other conditions apply, please specify them.

## Приоритет обращений

### FastNodes

Feed: `https://raw.githubusercontent.com/rtwo2/FastNodes/outputs/protocols/vless.txt`.

Terms: `https://raw.githubusercontent.com/rtwo2/FastNodes/main/DATA-TERMS.md`.

FastNodes уже требует видимую атрибуцию при перепубликации substantially unmodified output и допускает использование в составе более крупного сервиса, но прямо сохраняет права upstream-владельцев. Поэтому нужно попросить подтверждение именно для SemkaVPN и уточнить upstream-права.

### 0xRadikal/Free-v2ray-Configs

Feed: `https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/verified/configs_base64.txt`.

Проект публикует VLESS verified feed и MIT-лицензию к репозиторию, но README также говорит об агрегации публичных источников и содержит educational/research disclaimer. Нужно получить подтверждение, что downstream-публичная HAPP-подписка разрешена и что это относится к агрегированным endpoint.

### Au1rxx/free-vpn-subscriptions

Feed: `https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/v2ray-base64.txt`.

README описывает third-party volunteer nodes и educational/personal connectivity use. Это сильное указание на публичное использование клиентом, но не однозначное разрешение на перепубликацию в стороннем агрегаторе. Нужен отдельный grant или точное толкование условий владельца.

## Статус до ответа владельцев

Все перечисленные адаптеры должны оставаться с `permissionGranted: false`. Техническая доступность, MIT-лицензия, GitHub raw URL и отметка `verified` у upstream не являются достаточным основанием для включения в SemkaVPN.
