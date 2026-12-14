#!/usr/bin/env bash
# Reviewed one-time setup only. Without --install-approved, this script never changes the VPS.
set -Eeuo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
readonly repo='https://github.com/javanwebi/script'
readonly user='sanatpish-crm-deploy'
readonly home='/var/lib/sanatpish-crm-deploy'
readonly sudoers='/etc/sudoers.d/sanatpish-crm-deploy'
die(){ printf '%s\n' "$1" >&2; exit 1; }
[[ $# -ge 2 && $# -le 3 ]] || die 'USAGE: SCRIPT APPROVED_MAIN_SHA PUBLIC_KEY_FILE [--install-approved]'
revision="$1"; public_file="$2"; mode="${3:---check}"
[[ "$revision" =~ ^[a-f0-9]{40}$ && ( "$mode" == --check || "$mode" == --install-approved ) ]] || die 'INVALID_PIN_OR_MODE'
[[ -f "$public_file" && ! -L "$public_file" ]] || die 'PUBLIC_KEY_FILE_REQUIRED'
[[ "$(wc -l < "$public_file")" -le 1 && "$(wc -c < "$public_file")" -le 512 ]] || die 'SINGLE_ED25519_PUBLIC_KEY_REQUIRED'
IFS=' ' read -r key_type key_data unused < "$public_file" || [[ -n "${key_data:-}" ]]
[[ "$key_type" == ssh-ed25519 && "$key_data" =~ ^[A-Za-z0-9+/=]+$ ]] || die 'SINGLE_ED25519_PUBLIC_KEY_REQUIRED'
ssh-keygen -l -f "$public_file" >/dev/null 2>&1 || die 'PUBLIC_KEY_INVALID'
check_main() {
  local line
  line="$(GIT_TERMINAL_PROMPT=0 git ls-remote --exit-code "$repo.git" refs/heads/main)"
  [[ "$line" == "$revision"$'\t'refs/heads/main ]] || die 'APPROVED_REVISION_NOT_CURRENT_MAIN'
}
check_main
if [[ "$mode" == --check ]]; then
  printf '%s\n' 'CRM_BRIDGE_INPUTS_VALID_NO_SERVER_CHANGES'
  exit 0
fi
[[ "$EUID" == 0 ]] || die 'ROOT_REQUIRED_FOR_ONE_TIME_INSTALLATION'
! getent passwd "$user" >/dev/null && ! getent group "$user" >/dev/null || die 'DEPLOY_ACCOUNT_OR_GROUP_ALREADY_EXISTS'
[[ ! -e "$home" && ! -L "$home" && ! -e "$sudoers" && ! -L "$sudoers" ]] || die 'EXISTING_DEPLOY_SETTINGS_NOT_OVERWRITTEN'
for f in sanatpish-github-crm-gate sanatpish-crm-approved-receiver sanatpish-crm-bundle.py; do
  [[ ! -e "/usr/local/sbin/$f" && ! -L "/usr/local/sbin/$f" ]] || die 'EXISTING_WRAPPER_NOT_OVERWRITTEN'
done
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
base="https://raw.githubusercontent.com/javanwebi/script/$revision/ops"
for f in sanatpish-github-crm-gate.sh sanatpish-crm-approved-receiver.py deploy-crm-bundle.py; do
  curl -fsS --proto '=https' --max-time 25 "$base/$f" -o "$stage/$f"
  test -s "$stage/$f"
done
bash -n "$stage/sanatpish-github-crm-gate.sh"
python3 -m py_compile "$stage/sanatpish-crm-approved-receiver.py" "$stage/deploy-crm-bundle.py"
cat > "$stage/sudoers" <<'SUDOERS'
sanatpish-crm-deploy ALL=(root) NOPASSWD: /usr/local/sbin/sanatpish-crm-approved-receiver --probe, /usr/local/sbin/sanatpish-crm-approved-receiver ^[a-f0-9]{40}\ [1-9][0-9]{0,15}\ [1-9][0-9]{0,15}$
SUDOERS
chmod 0440 "$stage/sudoers"
visudo -cf "$stage/sudoers" >/dev/null
check_main
useradd --system --user-group --no-create-home --home-dir "$home" --shell /bin/bash "$user"
passwd -l "$user" >/dev/null
install -d -o root -g root -m 0755 "$home" "$home/.ssh"
printf 'restrict,command="/usr/local/sbin/sanatpish-github-crm-gate" ssh-ed25519 %s github-actions-crm-only\n' "$key_data" > "$stage/authorized_keys"
install -o root -g root -m 0644 "$stage/authorized_keys" "$home/.ssh/authorized_keys"
install -o root -g root -m 0755 "$stage/sanatpish-github-crm-gate.sh" /usr/local/sbin/sanatpish-github-crm-gate
install -o root -g root -m 0755 "$stage/sanatpish-crm-approved-receiver.py" /usr/local/sbin/sanatpish-crm-approved-receiver
install -o root -g root -m 0755 "$stage/deploy-crm-bundle.py" /usr/local/sbin/sanatpish-crm-bundle.py
install -o root -g root -m 0440 "$stage/sudoers" "$sudoers"
visudo -cf /etc/sudoers >/dev/null
printf '%s\n' 'CRM_BRIDGE_INSTALLED_NO_DEPLOYMENT_PERFORMED'
