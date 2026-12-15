# NSO fixtures

Captured 2026-12-14 from a dev Cisco NSO 6.7.2 (HTTP RESTCONF + JSON-RPC), then
scrubbed: device names renamed to `xr-1` (IOS-XR CLI NED cisco-iosxr-cli-7.76),
`arista-1` (arista-dcs-cli-5.32), `junos-1` (juniper-junos-nc-4.19); serials,
MACs and build users/hosts replaced. Do not add unscrubbed captures.

| File | Call |
|---|---|
| `xr-live-status.json`, `arista-live-status.json`, `junos-live-status.json` | JSON-RPC `get_schema` `{path: /ncs:devices/device{X}/live-status, levels: 3, insert_values: false, evaluate_when_entries: false}` → `result` (meta + data) |
| `xr-rpc.json` | same on `/ncs:devices/device{xr-1}/rpc` (empty for CLI NEDs) |
| `junos-rpc-levels2.json` | same on `/ncs:devices/device{junos-1}/rpc` with `levels: 2` (182 RPC containers with their action, no inputs) |
| `junos-rpc-get-software-information.json` | same on `.../rpc/jrpc:rpc-get-software-information/get-software-information`, `levels: 3` |
| `xr-device.json` | same on `/ncs:devices/device{xr-1}`, `levels: 1` |
| `xr-ned-modules.json`, `junos-ned-modules.json` | RESTCONF `GET /data/tailf-ncs:devices/ned-ids/ned-id=<ned-id>/module?fields=name;namespace` |
| `xr-exec-output.json`, `arista-exec-output.json` | RESTCONF `POST .../live-status/<ned-stats-module>:exec/any` `{"input":{"args":["show version"]}}` |
| `junos-software-output.json` | RESTCONF `POST .../rpc/junos-rpc:rpc-get-software-information/get-software-information` `{"input":{}}` (package list trimmed to 3) |
