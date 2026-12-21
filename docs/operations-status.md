# Operational status

Последняя проверка: 22 декабря 2026 года.

- Owned VLESS/Xray nodes: **0**.
- Fully VLESS-verified nodes: **0**.
- Connected third-party sources: **0**.
- Published working HAPP subscription: **нет**.
- Paid resources, cards, VPS, domains, provider APIs and automatic billing used: **нет**.
- GitHub Actions workflow: подготовлен для hourly control-plane checks и manual dispatch; расписание может задерживаться.

Workflow намеренно не создаёт фиктивные VLESS-ссылки. Он запускает typecheck, tests и build, а без настроенного provider adapter сообщает нулевое состояние. Для рабочего сервиса нужны собственные или явно разрешённые узлы, проверенный Xray/VLESS tunnel, endpoint подписки и секреты, добавленные в GitHub Actions Secrets без публикации в репозитории.
