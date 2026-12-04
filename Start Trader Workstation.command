#!/bin/bash
# Double-click to start the Trader Workstation data server and open it in your browser.
cd "$(dirname "$0")"
if lsof -iTCP:8781 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Trader Workstation is already running."
else
  echo "Starting Trader Workstation… (close this window to stop it)"
  node serve.js &
  sleep 1
fi
open "http://localhost:8781"
open "http://localhost:8781/pulse"
wait
