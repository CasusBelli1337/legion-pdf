#!/usr/bin/env bash
# Helpers for QA of the installed Legion PDF on the Windows VM, from this machine
# (docs/references/updates.md, "Proving it on Windows"):
#   scripts/win-qa/vm.sh setup                    copy the PowerShell helpers to the VM
#   scripts/win-qa/vm.sh shot <name>              picture of the VM's screen -> $QA_SHOTS/<name>.png
#   scripts/win-qa/vm.sh uia <name> <process> [-Press '"Next >"'] [-Untick '"Run Legion PDF"']
#                                                 a window's words (and a button pressed)
#   scripts/win-qa/vm.sh desk <program> [arguments] [-Wait]   start it in the desktop session
#   scripts/win-qa/vm.sh ps <helper.ps1> [args]   run a helper in the SSH session
# The helpers live in %USERPROFILE%\legion-qa on the VM; pictures land there in shots\ and come
# back to $QA_SHOTS here (default release/win-qa/shots, git-ignored).
#   QA_WIN   that folder's full Windows path, e.g. 'C:\Users\<user>\legion-qa'. Unset, it is
#            asked of the VM: its SSH user's profile, where `setup` copies the helpers.
set -euo pipefail

VM=${LEGION_PDF_BUILD_VM:-word-vm}
QA_DIR='legion-qa'
QA_SHOTS=${QA_SHOTS:-$PWD/release/win-qa/shots}

vm() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$VM" "$@"; }

# The folder's full Windows path: Task Scheduler does not expand %USERPROFILE% in arguments, so
# the desktop-session helpers need it spelled out. Read from the VM, never guessed. Called in
# the script's own shell (not in $(...)), so a failure stops the script.
resolve_qa_win() {
  [ -n "${QA_WIN:-}" ] && return 0
  local profile
  profile=$(vm 'Write-Output $env:USERPROFILE' | tr -d '\r') || profile=''
  if [ -z "$profile" ]; then
    echo "vm.sh: could not read the VM's user profile; set QA_WIN='C:\\Users\\<user>\\legion-qa'" >&2
    exit 1
  fi
  QA_WIN="$profile\\$QA_DIR"
}

# PowerShell calling PowerShell, so quoted arguments such as -Press "Next >" arrive whole.
vm_ps() {
  local script=$1
  shift
  vm "Set-ExecutionPolicy -Scope Process Bypass -Force; & $QA_DIR\\$script $*"
}

vm_desk() {
  local exe=$1 args=${2:-} wait=${3:-}
  vm_ps desk.ps1 -Exe "'$exe'" ${args:+-Arguments "'$args'"} "$wait"
}

# Runs a helper INSIDE the desktop session and waits for it. conhost --headless: Windows 11
# would otherwise open a Terminal window for it, right into the picture being taken.
vm_desk_ps() {
  local script=$1
  shift
  resolve_qa_win
  vm_desk 'C:\Windows\System32\conhost.exe' "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File $QA_WIN\\$script $*" -Wait
}

vm_setup() {
  mkdir -p "$QA_SHOTS"
  vm "New-Item -ItemType Directory -Force $QA_DIR\\shots, $QA_DIR\\docs | Out-Null"
  scp -q scripts/win-qa/*.ps1 "$VM:$QA_DIR/"
}

vm_shot() {
  mkdir -p "$QA_SHOTS"
  resolve_qa_win
  vm_desk_ps shot.ps1 -Out "$QA_WIN\\shots\\$1.png" >/dev/null
  scp -q "$VM:$QA_DIR/shots/$1.png" "$QA_SHOTS/" && echo "$QA_SHOTS/$1.png"
}

vm_uia() {
  local name=$1 process=$2
  shift 2
  mkdir -p "$QA_SHOTS"
  resolve_qa_win
  vm_desk_ps uia.ps1 -Out "$QA_WIN\\shots\\$name.txt" -Process "$process" "$@" >/dev/null
  scp -q "$VM:$QA_DIR/shots/$name.txt" "$QA_SHOTS/" && cat "$QA_SHOTS/$name.txt"
}

command=${1:?usage: scripts/win-qa/vm.sh setup|shot|uia|desk|ps ...}
shift
"vm_$command" "$@"
