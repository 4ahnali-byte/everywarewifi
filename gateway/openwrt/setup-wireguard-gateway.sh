#!/bin/sh
# WiFi Everywhere — Home Gateway WireGuard Setup Template (OpenWrt / Linux)
# IMPORTANT:
#   - This script NEVER flashes firmware automatically.
#   - Review every line carefully and run only with explicit user approval.
#   - Private keys are generated locally on your router/gateway and NEVER uploaded.

set -eu

WG_IFACE="wg0"
WG_PORT="51820"
WG_SUBNET="10.66.66.1/24"

echo "WiFi Everywhere — WireGuard Gateway Preflight"
echo "Checking system architecture and memory..."
uname -m
free -m

if command -v opkg >/dev/null 2>&1; then
  echo "Detected OpenWrt environment."
  echo "To install WireGuard manually after approval, run:"
  echo "  opkg update && opkg install wireguard-tools luci-proto-wireguard qrencode"
elif command -v apt-get >/dev/null 2>&1; then
  echo "Detected Debian/Ubuntu Linux dedicated gateway."
  echo "To install WireGuard manually after approval, run:"
  echo "  sudo apt-get update && sudo apt-get install -y wireguard qrencode iptables"
else
  echo "Unsupported package manager. Install wireguard-tools manually."
  exit 1
fi

echo ""
echo "Dry-run complete. No router settings, firewall rules, or firmware were modified."
echo "Generate keys strictly on the gateway with:"
echo "  umask 077 && wg genkey | tee /etc/wireguard/private.key | wg pubkey > /etc/wireguard/public.key"
echo "Paste ONLY the contents of public.key into the WiFi Everywhere Router Setup Wizard."
