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

Switching the feature off hides the NSO tab, the NSO Services panel, the
status bar item, the session menu entry, the command and the AI tools. Saved
servers and session links are kept.

## Opening NSO

NSO opens as a tab in the main window, one tab per NSO server, with three
sections: **Devices**, **Services** and **Explorer**. The header shows the
NSO version and connection state; **Refresh** reloads everything.

- Settings → Integrations → Cisco NSO → **Open** on a server.
- Command palette → **Cisco NSO…**.
- The **NSO** item on the left of the status bar → **Open** on a server.
- The **NSO Services** panel in the left sidebar.
- Right-click a session → **Show in Cisco NSO...** (opens the linked device;
  without a link it looks for the device with the same name or address).

## Linking sessions to NSO devices

A NetStacks session can be linked to its device in NSO (one device per NSO
server). Linked sessions show an **NSO** badge in the Sessions panel. Links
are made in any of these ways:

- Session settings → **NSO** tab: pick the device, or **Find match** (same
  name, then same address, then same short name). **Clear** removes the link.
  The link is saved with the session.
- NSO tab → Devices → a device → **Link to session…**.
- **Auto-link all…** proposes a session for every unlinked device. Devices with
  more than one matching session start unchecked: choose the session first.
- **Import as sessions…** creates sessions for the selected devices and links
  them. A device that matches exactly one existing session is linked to it
  instead of creating a duplicate.

Links whose NSO device no longer exists are listed under **Linked, missing in
NSO**, with **Relink** and **Remove**.

## Devices

The device list shows each device's address, NED, admin state (locked devices
are marked) and the linked session. Filter it, or group it by NED or admin
state. Choosing a device opens these views; Live and Actions & RPCs only
appear when the device's NED offers something there:

- **Overview**: what NSO knows about the device, and its session: **Open SSH**,
  **Open Console**, **Session settings**, **Unlink** (or **Link to session…**
  and **Create session**).
- **Live**: a command console that runs commands on the device through NSO's
  live-status exec actions (whatever the NED provides, e.g. `exec/any` on
  IOS-XR and Arista). Read-only commands (show, ping, ...) run straight away;
  anything else asks first. Up/Down recalls earlier commands; **Options**
  shows the action's other inputs. Below it, the NED's live state tables
  (interfaces, inventory, LLDP, ...) can be read with one click.
- **Actions & RPCs**: NSO's device actions (check-sync, compare-config,
  sync-from, ...), other live-status actions, and the NED's RPCs (for example
  the Junos RPCs). Each shows a form built from its YANG input. Read-only
  device actions run straight away; everything else asks first.
- **Config**: the device configuration stored in NSO (as of the last sync) as
  CLI, XML or JSON, with **Copy**.
- **Services**: the service instances that configure this device (shown when
  there are any). Choosing one opens it in Services.

Nothing about live commands, RPCs or actions is built into NetStacks: they are
read from the NED models NSO has loaded, and NSO's access rules decide what
the user may run (entries NSO does not allow are greyed out).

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

The **NSO Services** panel in the left sidebar lists the services and their
instances (filter by service name or instance key). Choosing one, or **+** for
a new instance, opens it in the NSO tab.

## Explorer

Browses NSO's whole data model: every YANG module NSO has loaded, then its
containers and lists, one level at a time. Choosing a container or list (or
typing a keypath) opens the same generated editor the Services section uses.

## Status bar

The **NSO** item on the left of the status bar shows how many NSO servers
are set up, or how many cannot be reached (in red). Each server is tested once
at start-up; there is no polling. Its popover lists the servers with version,
device count, **Test** and **Open**, shows the device linked to the active
session (**Show device in NSO**), and links to the NSO settings. Hide it with the
**Cisco NSO** switch in the status bar settings.

## AI assistant

When NSO is on and a server exists, the assistant gets these tools:

- `nso_list_devices`: the devices NSO manages.
- `nso_get_model`: the service list and YANG models, with RESTCONF paths.
- `nso_device_capabilities`: what one device's NED offers (live exec
  commands, live actions, RPCs, device actions, state tables).
- `nso_restconf`: any RESTCONF request.
- `nso_live_exec`: run one CLI command on a device through NSO live-status.

`list_sessions` also reports each session's NSO links.

The rule is simple: **a GET is a read, anything else is a change.** GET
requests run freely. Any other request (POST, PUT, PATCH, DELETE, and every
`nso_live_exec`, which posts to NSO) is refused unless **AI Config Mode** is on
in Settings → AI, and even then it needs approval in Auto mode. The assistant
is told to dry-run an edit before committing it.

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
