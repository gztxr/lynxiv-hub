#!/bin/sh
# Open or focus Lynxiv Hub, optionally on a view or action:  hub-open.sh [home|capture|shopping|stock|projects|ideas|scan]
DIR="$(dirname "$(readlink -f "$0")")/.."
GO="${1:+--go=$1}"
if hyprctl clients -j 2>/dev/null | grep -q '"class": "lynxiv-hub"'; then
  "$DIR/run.sh" $GO >/dev/null 2>&1   # hands the view to the open window and exits
  hyprctl dispatch focuswindow class:lynxiv-hub >/dev/null 2>&1
else
  setsid "$DIR/run.sh" $GO >/dev/null 2>&1 &
fi
