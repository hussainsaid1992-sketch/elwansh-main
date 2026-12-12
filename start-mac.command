#!/bin/sh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "Node.js was not found on this computer."
  echo "Install the LTS version from https://nodejs.org/en/download"
  echo "then double-click this file again."
  echo ""
  read -r _
  exit 1
fi

node server.js
echo ""
echo "The server has stopped. You can close this window."
