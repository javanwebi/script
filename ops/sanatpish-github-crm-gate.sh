#!/usr/bin/env bash
# Install as a root-owned forced command for the dedicated CRM key; no general shell.
set -euo pipefail
if [[ "${SSH_ORIGINAL_COMMAND:-}" == 'crm-probe-v1' ]]; then
  exec /usr/bin/sudo -n /usr/local/sbin/sanatpish-crm-approved-receiver --probe
fi
readonly format='^crm-release-v1 ([a-f0-9]{40}) ([a-f0-9]{64})$'
if [[ ! "${SSH_ORIGINAL_COMMAND:-}" =~ $format ]]; then
  printf '%s\n' CRM_RELEASE_COMMAND_DENIED >&2
  exit 2
fi
exec /usr/bin/sudo -n /usr/local/sbin/sanatpish-crm-approved-receiver "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
