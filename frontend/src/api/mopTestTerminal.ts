// MOP Test Terminal API — execute commands on devices for MOP testing
// Enterprise mode: POST /api/devices/{deviceId}/exec-command (controller)
// Standalone mode: POST /mop/test-command (sidecar, using session ID as target)

import { getClient, getCurrentMode } from './client';

export interface ExecCommandResult {
  success: boolean;
  output: string;
  error?: string;
  execution_time_ms: number;
}

/**
 * Execute a command on a device for MOP testing.
 * In enterprise mode, calls the controller's device exec-command endpoint.
 * In standalone mode, calls the sidecar's MOP test-command endpoint (same
 * read-only command filter as the AI tool route).
 */
export async function execMopCommand(
  deviceId: string,
  command: string,
  timeoutSecs?: number
): Promise<ExecCommandResult> {
  const client = getClient();
  const mode = getCurrentMode();

  try {
    if (mode === 'enterprise') {
      const res = await client.http.post(`/devices/${deviceId}/exec-command`, {
        command,
        timeout_secs: timeoutSecs ?? 30,
      });
      return res.data;
    } else {
      // The Test Terminal's own route: testing a step does not need the AI feature.
      const res = await client.http.post('/mop/test-command', {
        session_id: deviceId,
        command,
        timeout_secs: timeoutSecs ?? 30,
      });
      return res.data;
    }
  } catch (err: any) {
    // Error bodies are `{error, code}`, not an ExecCommandResult: surface the
    // message in `error` so the caller's error display works.
    const apiError = err?.response?.data?.error;
    return {
      success: false,
      output: '',
      error: typeof apiError === 'string' && apiError ? apiError : err?.message || String(err),
      execution_time_ms: 0,
    };
  }
}
