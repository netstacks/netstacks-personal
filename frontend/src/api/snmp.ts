// API client for SNMP operations — mode-aware (standalone → agent, enterprise → Controller)

import { getClient, getCurrentMode } from './client';

// === Request Types ===

/**
 * Optional jump-host fields. Set at most one — backend rejects both.
 * When set, the agent runs net-snmp CLI tools on the jump (over SSH)
 * instead of going direct over UDP. Required for devices reachable only
 * via a bastion (since SSH only forwards TCP and SNMP is UDP).
 */
export interface SnmpJumpRef {
  jump_host_id?: string | null;
  jump_session_id?: string | null;
}

/** SNMP GET request */
export interface SnmpGetRequest extends SnmpJumpRef {
  // Personal mode
  host?: string;
  community?: string;
  // When the request omits jump fields, the named profile's jump
  // configuration is the fallback (mirrors snmpTryCommunities).
  profileId?: string;
  // Enterprise mode
  deviceId?: string;
  // Shared
  oids: string[];
  port?: number;
}

/** SNMP WALK request */
export interface SnmpWalkRequest extends SnmpJumpRef {
  // Personal mode
  host?: string;
  community?: string;
  profileId?: string;
  // Enterprise mode
  deviceId?: string;
  // Shared
  rootOid: string;
  port?: number;
}

/** SNMP try-communities request */
export interface SnmpTryCommunityRequest extends SnmpJumpRef {
  // Personal mode
  host?: string;
  profileId?: string;
  // Enterprise mode
  deviceId?: string;
  // Shared
  port?: number;
}

// === Response Types ===

/** Single SNMP value entry with its OID */
export interface SnmpValueEntry {
  oid: string;
  value: unknown;
  value_type: string;
}

const isByteArray = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((b) => typeof b === 'number');

/** OCTET STRING bytes: printable ASCII as text, otherwise colon-separated hex. */
function formatSnmpBytes(bytes: number[]): string {
  const printable = bytes.every((b) => b >= 0x20 && b <= 0x7e);
  return printable
    ? String.fromCharCode(...bytes)
    : bytes.map((b) => b.toString(16).padStart(2, '0')).join(':');
}

/**
 * Render an agent SNMP value for display. The agent serializes its SnmpValue
 * enum as `{type, value}` (serde tag/content); unit variants such as
 * `{type: 'Null'}` have no `value` key and render as their type name.
 */
export function formatSnmpValue(value: unknown): string {
  if (isByteArray(value)) return formatSnmpBytes(value);
  if (typeof value !== 'object' || value === null) return String(value);
  const v = value as { type?: unknown; value?: unknown };
  if (!('value' in v)) return String(v.type ?? '');
  if (isByteArray(v.value)) return formatSnmpBytes(v.value);
  return String(v.value ?? value);
}

/** SNMP GET response */
export interface SnmpGetResponse {
  values: SnmpValueEntry[];
}

/** SNMP WALK response */
export interface SnmpWalkResponse {
  entries: SnmpValueEntry[];
  rootOid: string;
}

/** SNMP try-communities response */
export interface SnmpTryCommunityResponse {
  community: string;
  sysName: string;
}

/** SNMP interface stats response (from IF-MIB counters) */
export interface SnmpInterfaceStatsResponse {
  ifIndex: number;
  ifDescr: string;
  ifAlias: string;
  operStatus: number;
  operStatusText: string;
  adminStatus: number;
  adminStatusText: string;
  ifType: number;
  ifTypeText: string;
  mtu: number;
  physAddress: string;
  lastChange: number;
  speedMbps: number;
  inOctets: number;
  outOctets: number;
  inErrors: number;
  outErrors: number;
  inDiscards: number;
  outDiscards: number;
  inUcastPkts: number;
  outUcastPkts: number;
  inMulticastPkts: number;
  outMulticastPkts: number;
  inBroadcastPkts: number;
  outBroadcastPkts: number;
  hcCounters: boolean;
}

/** SNMP interface stats request (explicit community) */
export interface SnmpInterfaceStatsRequest extends SnmpJumpRef {
  // Personal mode
  host?: string;
  community?: string;
  profileId?: string;
  // Enterprise mode
  deviceId?: string;
  // Shared
  interfaceName: string;
  port?: number;
}

/** SNMP try-interface-stats request (vault community resolution) */
export interface SnmpTryInterfaceStatsRequest extends SnmpJumpRef {
  // Personal mode
  host?: string;
  profileId?: string;
  // Enterprise mode
  deviceId?: string;
  // Shared
  interfaceName: string;
  port?: number;
}

// === API Functions ===

/**
 * Perform an SNMP GET for one or more OIDs on a device.
 */
export async function snmpGet(req: SnmpGetRequest): Promise<SnmpGetResponse> {
  if (getCurrentMode() === 'enterprise') {
    const { data } = await getClient().http.post('/snmp/get', {
      deviceId: req.deviceId,
      oids: req.oids,
      port: req.port,
    });
    return data;
  }
  // Personal mode — direct to agent
  try {
    const { data } = await getClient().http.post('/snmp/get', {
      host: req.host,
      community: req.community,
      oids: req.oids,
      port: req.port,
      profileId: req.profileId,
      jumpHostId: req.jump_host_id,
      jumpSessionId: req.jump_session_id,
    });
    return data;
  } catch (err: unknown) {
    throw snmpFailure('GET', err);
  }
}

/**
 * Perform an SNMP WALK of a subtree on a device.
 */
export async function snmpWalk(req: SnmpWalkRequest): Promise<SnmpWalkResponse> {
  if (getCurrentMode() === 'enterprise') {
    const { data } = await getClient().http.post('/snmp/walk', {
      deviceId: req.deviceId,
      rootOid: req.rootOid,
      port: req.port,
    });
    return data;
  }
  try {
    const { data } = await getClient().http.post('/snmp/walk', {
      host: req.host,
      community: req.community,
      rootOid: req.rootOid,
      port: req.port,
      profileId: req.profileId,
      jumpHostId: req.jump_host_id,
      jumpSessionId: req.jump_session_id,
    });
    return data;
  } catch (err: unknown) {
    throw snmpFailure('WALK', err);
  }
}

/**
 * Try SNMP community strings from vault.
 * Personal mode: uses profile vault. Enterprise mode: uses device's SNMP credential.
 */
export async function snmpTryCommunities(req: SnmpTryCommunityRequest): Promise<SnmpTryCommunityResponse> {
  if (getCurrentMode() === 'enterprise') {
    const { data } = await getClient().http.post('/snmp/try-communities', {
      deviceId: req.deviceId,
      port: req.port,
    });
    return data;
  }
  try {
    const { data } = await getClient().http.post('/snmp/try-communities', {
      host: req.host,
      profileId: req.profileId,
      port: req.port,
      jumpHostId: req.jump_host_id,
      jumpSessionId: req.jump_session_id,
    });
    return data;
  } catch (err: unknown) {
    throw snmpFailure('try-communities', err);
  }
}

// Per-call timeout for interface-stats SNMP. Tighter than the client
// default (30s) because LinkDetailTab fans these out to two endpoints
// in parallel and one unreachable side blocks the whole tab. Must stay
// above the agent's own worst case (try-interface-stats walks the
// ifTable once per vault community with its own per-walk timeout —
// roughly 20s when every community times out), otherwise the client
// gives up first and the user sees a bare timeout instead of the
// agent's diagnosis.
const INTERFACE_STATS_TIMEOUT_MS = 25000;

/** Build the error for a failed SNMP call without leaking "(undefined)"
 *  when there was no HTTP response (timeout / network error). */
function snmpFailure(op: string, err: unknown): Error {
  const axiosErr = err as { response?: { data?: { error?: string }; status?: number }; message?: string };
  if (axiosErr.response?.data?.error) return new Error(axiosErr.response.data.error);
  if (axiosErr.response?.status) return new Error(`SNMP ${op} failed (${axiosErr.response.status})`);
  return new Error(`SNMP ${op} failed: ${axiosErr.message || 'no response from agent'}`);
}

/**
 * Get SNMP interface stats using an explicit community string.
 */
export async function snmpInterfaceStats(req: SnmpInterfaceStatsRequest): Promise<SnmpInterfaceStatsResponse> {
  if (getCurrentMode() === 'enterprise') {
    const { data } = await getClient().http.post('/snmp/interface-stats', {
      deviceId: req.deviceId,
      interfaceName: req.interfaceName,
      community: req.community,
      port: req.port,
    }, { timeout: INTERFACE_STATS_TIMEOUT_MS });
    return data;
  }
  try {
    const { data } = await getClient().http.post('/snmp/interface-stats', {
      host: req.host,
      community: req.community,
      interfaceName: req.interfaceName,
      port: req.port,
      profileId: req.profileId,
      jumpHostId: req.jump_host_id,
      jumpSessionId: req.jump_session_id,
    }, { timeout: INTERFACE_STATS_TIMEOUT_MS });
    return data;
  } catch (err: unknown) {
    throw snmpFailure('interface-stats', err);
  }
}

/**
 * Get SNMP interface stats using community strings from vault.
 * Personal mode: uses profile vault. Enterprise mode: uses device's SNMP credential.
 */
export async function snmpTryInterfaceStats(req: SnmpTryInterfaceStatsRequest): Promise<SnmpInterfaceStatsResponse> {
  if (getCurrentMode() === 'enterprise') {
    const { data } = await getClient().http.post('/snmp/try-interface-stats', {
      deviceId: req.deviceId,
      interfaceName: req.interfaceName,
      port: req.port,
    }, { timeout: INTERFACE_STATS_TIMEOUT_MS });
    return data;
  }
  try {
    const { data } = await getClient().http.post('/snmp/try-interface-stats', {
      host: req.host,
      profileId: req.profileId,
      interfaceName: req.interfaceName,
      port: req.port,
      jumpHostId: req.jump_host_id,
      jumpSessionId: req.jump_session_id,
    }, { timeout: INTERFACE_STATS_TIMEOUT_MS });
    return data;
  } catch (err: unknown) {
    throw snmpFailure('try-interface-stats', err);
  }
}
