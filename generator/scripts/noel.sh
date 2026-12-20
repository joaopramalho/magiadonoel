#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")/.."
label=br.magiadonoel.generator
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
log="$HOME/Library/Logs/$label.log"
service="$domain/$label"
case "${1:-}" in
  run) exec .venv/bin/python -m src.cli worker ;;
  install)
    test -x .venv/bin/python || { echo "Execute make setup primeiro"; exit 1; }
    mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
    .venv/bin/python - "$plist" "$label" "$log" <<'PY'
import os, plistlib, sys
file, label, log = sys.argv[1:]
root = os.getcwd()
job = dict(Label=label, WorkingDirectory=root,
    ProgramArguments=[root+"/.venv/bin/python","-m","src.cli","worker"],
    EnvironmentVariables={"PATH":os.environ["PATH"]},
    KeepAlive=True,RunAtLoad=True,ThrottleInterval=30,
    StandardOutPath=log,StandardErrorPath=log)
with open(file,"wb") as out:
    plistlib.dump(job,out)
PY
    plutil -lint "$plist"
    launchctl bootstrap "$domain" "$plist" || launchctl print "$service" ;;
  start) launchctl bootstrap "$domain" "$plist" ;;
  stop) launchctl bootout "$service" ;;
  status) launchctl print "$service" ;;
  restart) launchctl kickstart -k "$service" ;;
  logs) tail -n 80 -F "$log" ;;
  uninstall)
    if launchctl print "$service" >/dev/null 2>&1; then launchctl bootout "$service"; fi
    rm -f "$plist" ;;
  *) echo "Uso: scripts/noel.sh run|install|start|stop|restart|status|logs|uninstall"; exit 2 ;;
esac
