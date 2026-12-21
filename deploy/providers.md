# Provider lifecycle adapters

SemkaVPN must manage real VLESS/Xray infrastructure through explicit provider adapters. A provider adapter is responsible for price estimation, resource creation, public address discovery, health checks, and retirement. The control plane must never invent a node record when the provider has not confirmed the resource.

The hourly reconciliation order is: estimate cost, create replacement candidates, install/configure Xray, validate VLESS reachability and client import, register healthy nodes, publish the updated subscription, then drain and retire failed or obsolete nodes. Existing healthy nodes are not retired before a replacement is validated.

Budget policy must include a monthly cap, per-provider caps, maximum node count, and a fail-closed behavior when price data or API limits are unknown. Provider credentials belong in managed secrets. Provisioning is not run in this repository until the owner connects a provider account and explicitly authorizes spending.

Possible adapters can be added for providers such as Hetzner Cloud, DigitalOcean, Vultr, or another provider supported by the operator. No provider is enabled by default and no free VPS is assumed.
