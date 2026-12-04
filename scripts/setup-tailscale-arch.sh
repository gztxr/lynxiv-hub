#!/bin/sh
# One-time setup so your iPhone can reach Lynxiv Hub from anywhere. Run with sudo.
set -e
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo $0"; exit 1; }
pacman -S --needed --noconfirm tailscale
systemctl enable --now tailscaled
if systemctl is-active --quiet firewalld; then
  firewall-cmd --permanent --zone=trusted --add-interface=tailscale0
  firewall-cmd --reload
fi
echo
echo "Now sign in to Tailscale (use the same account as on your iPhone):"
tailscale up --operator="${SUDO_USER:-$USER}"
echo
echo "Done. Tailscale address of this PC: $(tailscale ip -4 | head -1)"
