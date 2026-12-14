# Cisco NSO

NetStacks can work with a Cisco NSO (Network Services Orchestrator) server as
the signed-in engineer: each user adds their own NSO server and logs in with
their own NSO username and password. Nothing is installed on NSO and nothing
runs on a NetStacks Controller. NSO's own access rules (NACM) apply to
everything NetStacks does.

The feature is optional and off by default.

## Turning it on

1. Settings → Integrations → Cisco NSO → switch on **Enable Cisco NSO**.
2. Create an API Resource (Workspaces → API) for the NSO server:
   - Base URL: NSO's web server, for example `https://nso.example.com:8888`
     (the address that serves `/restconf` and `/jsonrpc`).
   - Auth: Basic, with the NSO username and password.
   - Test path: `/restconf/data/tailf-ncs-monitoring:ncs-state/version`.
   - Turn off certificate verification only for a self-signed lab server.
3. Back in Settings → Integrations → Cisco NSO, choose **+ Add NSO server**,
   name it and pick that API Resource. **Test** shows the NSO version.

Switching the feature off hides the NSO window, the session menu entry, the
command and the AI tools. Saved servers are kept.

## Opening NSO

- Settings → Integrations → Cisco NSO → **Open** on a server.
- Command palette → **Cisco NSO…**.
- Right-click a session → **Show in Cisco NSO...** (finds the NSO device with
  the same name or management address).

## Devices

Lists the devices NSO manages (name, address, NED). Select devices and choose
**Import as sessions…** to create NetStacks sessions for them. NSO does not
hand out device passwords, so pick a credential profile for the new sessions.
Devices that already have a session (same name or address) are skipped.

Choosing a device shows the actions NSO's model offers for it, such as
check-sync, compare-config and sync-from, plus **Show config stored in NSO**.
Actions that only read run straight away; anything else asks first.

## Services

The service list, every form field and every action are read from the NSO
server's YANG models. NetStacks has no built-in knowledge of any service, so a
new or changed service package shows up as soon as NSO has loaded it.

1. Choose a service. NetStacks reads its model and lists the instances.
2. **+ New instance** or choose an existing one. The form shows each field
   with its type, allowed values, keys and required marks from the model.
3. **Payload (JSON)** shows exactly what will be sent and can be edited by
   hand.
4. **Dry-run** asks NSO what would change (device commands, NSO diff or XML)
   without changing anything.
5. **Commit** applies it. **Delete…** runs a dry-run of the removal first.

"Open another model path" builds the same kind of form for any list or
container in NSO, for example `/ncs:devices/authgroups/group`.

## AI assistant

When NSO is on and a server exists, the assistant gets three tools:
`nso_list_devices`, `nso_get_model` (service list and YANG models) and
`nso_restconf` (any RESTCONF request). Reads run freely. Anything that is not
a GET needs approval in Auto mode, and the assistant is told to dry-run an
edit before committing it.

## Troubleshooting

- **NSO rejected the username or password**: fix the API Resource's Basic
  auth credentials.
- **Could not reach NSO** / certificate errors: check the base URL and port;
  for a self-signed certificate turn off verification on the API Resource.
- **The service list is empty or fails**: the service list and forms use NSO's
  JSON-RPC API on the same web server (`/jsonrpc`). It must be reachable and
  the user must be allowed to log in to the web UI.
- **A dry-run shows no device changes**: "Device commands" only covers CLI
  devices; switch the format to "NSO diff".
