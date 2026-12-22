#!/bin/sh
# WiFi Everywhere — Safe Home Gateway WireGuard Setup Script (OpenWrt / Linux)
#
# Safety guarantees:
#   1. DRY-RUN BY DEFAULT — no router settings or packages are modified without --apply AND interactive "APPROVE".
#   2. NEVER flashes firmware automatically.
#   3. Private keys are generated locally on this gateway and NEVER uploaded.
#   4. Stock consumer routers (e.g. many Tenda models) without WireGuard support should remain untouched;
#      attach a dedicated Debian/Ubuntu Linux gateway (e.g. Raspberry Pi) to the LAN instead.

set -eu

MODE="dry-run"
WG_IFACE="${WG_IFACE:-wg0}"
WG_PORT="${WG_PORT:-51820}"
WG_ADDR_V4="${WG_ADDR_V4:-10.66.66.1/24}"
WAN_IFACE="${WAN_IFACE:-eth0}"
ENDPOINT_HOST="${ENDPOINT_HOST:-}"

if [ "${1:-}" = "--apply" ]; then
  MODE="apply"
fi

echo "=== WiFi Everywhere — WireGuard Gateway Setup ($MODE) ==="
echo "Architecture: $(uname -m)"
echo "Memory:"
free -m || true
echo ""

detect_os() {
  if command -v opkg >/dev/null 2>&1; then
    echo "openwrt"
  elif command -v apt-get >/dev/null 2>&1; then
    echo "debian"
  else
    echo "unsupported"
  fi
}

OS_KIND="$(detect_os)"
echo "Detected environment: $OS_KIND"
if [ "$OS_KIND" = "unsupported" ]; then
  echo "ERROR: Unsupported package manager. Use OpenWrt 22.03+/23.05+ or a Debian/Ubuntu Linux gateway."
  exit 1
fi

echo ""
echo "Planned configuration:"
echo "  Interface : $WG_IFACE"
echo "  UDP Port  : $WG_PORT"
echo "  Subnet    : $WG_ADDR_V4"
echo "  WAN iface : $WAN_IFACE"
echo "  Endpoint  : ${ENDPOINT_HOST:-<configure DDNS or public IP manually>}"
echo ""
echo "Firewall / Routing / DNS plan:"
echo "  - Enable IPv4 forwarding (net.ipv4.ip_forward=1)"
echo "  - Allow inbound UDP/$WG_PORT on WAN (requires public IP or port forward; CGNAT needs a relay)"
echo "  - NAT masquerade outbound traffic from $WG_ADDR_V4 to $WAN_IFACE"
echo "  - Forward DNS queries from $WG_IFACE to local resolver / upstream DNS"
echo ""

if [ "$MODE" = "dry-run" ]; then
  echo "Dry-run complete. No changes were applied."
  echo "To apply after reviewing every line, run: sh $0 --apply"
  exit 0
fi

printf "Type APPROVE to proceed with WireGuard setup on this device: "
read -r CONFIRM
if [ "$CONFIRM" != "APPROVE" ]; then
  echo "Aborted. No changes were made."
  exit 1
fi

if [ "$OS_KIND" = "openwrt" ]; then
  echo "Installing WireGuard packages on OpenWrt..."
  opkg update
  opkg install wireguard-tools luci-proto-wireguard qrencode

  mkdir -p /etc/wireguard
  chmod 700 /etc/wireguard
  if [ ! -f /etc/wireguard/private.key ]; then
    umask 077
    wg genkey | tee /etc/wireguard/private.key | wg pubkey > /etc/wireguard/public.key
  fi

  echo "Configure UCI interface, firewall zone, UDP/$WG_PORT allow rule, and dnsmasq listening on $WG_IFACE:"
  echo "  uci set network.$WG_IFACE=interface"
  echo "  uci set network.$WG_IFACE.proto='wireguard'"
  echo "  uci set network.$WG_IFACE.listen_port='$WG_PORT'"
  echo "  uci add_list network.$WG_IFACE.addresses='$WG_ADDR_V4'"
  echo "  uci commit network && /etc/init.d/network reload"
else
  echo "Installing WireGuard packages on Debian/Ubuntu dedicated gateway..."
  sudo apt-get update
  sudo apt-get install -y wireguard qrencode iptables-persistent

  sudo mkdir -p /etc/wireguard
  sudo chmod 700 /etc/wireguard
  if [ ! -f /etc/wireguard/private.key ]; then
    sudo sh -c 'umask 077 && wg genkey | tee /etc/wireguard/private.key | wg pubkey > /etc/wireguard/public.key'
  fi

  echo "Enabling IPv4 forwarding..."
  sudo sysctl -w net.ipv4.ip_forward=1
  echo "net.ipv4.ip_forward=1" | sudo tee /etc/sysctl.d/99-wifi-everywhere.conf >/dev/null

  PRIV_KEY="$(sudo cat /etc/wireguard/private.key)"
  sudo sh -c "umask 077 && cat > /etc/wireguard/$WG_IFACE.conf <<EOF
[Interface]
PrivateKey = $PRIV_KEY
Address = $WG_ADDR_V4
ListenPort = $WG_PORT
PostUp = iptables -A FORWARD -i %i -j ACCEPT; iptables -t nat -A POSTROUTING -o $WAN_IFACE -j MASQUERADE
PostDown = iptables -D FORWARD -i %i -j ACCEPT; iptables -t nat -D POSTROUTING -o $WAN_IFACE -j MASQUERADE
EOF"
  unset PRIV_KEY

  echo "Enable and start WireGuard service:"
  echo "  sudo systemctl enable --now wg-quick@$WG_IFACE"
fi

echo ""
echo "Gateway setup prepared."
echo "Paste ONLY the public key below into WiFi Everywhere Router Setup (NEVER share private.key):"
if [ "$OS_KIND" = "openwrt" ]; then
  cat /etc/wireguard/public.key
else
  sudo cat /etc/wireguard/public.key
fi
echo ""
echo "To add a paired device peer later (public key only):"
echo "  sudo wg set $WG_IFACE peer <DEVICE_PUBLIC_KEY> allowed-ips 10.66.66.X/32"
