/** Known Telegram DC entry IPs used by CF Worker allow-list + SOCKS bridge. */
export const TELEGRAM_DC_IPS: Record<number, string[]> = {
  1: ["149.154.175.50", "149.154.175.53"],
  2: ["149.154.167.50", "149.154.167.51", "149.154.167.41"],
  3: ["149.154.175.100", "149.154.175.104"],
  4: ["149.154.167.91", "149.154.167.92"],
  5: ["91.108.56.100", "91.108.56.109", "149.154.171.5"],
  203: ["91.105.192.100"],
};

export const ALL_TELEGRAM_DC_IPS = Array.from(
  new Set(Object.values(TELEGRAM_DC_IPS).flat()),
);

export function isTelegramDcIp(ip: string): boolean {
  return ALL_TELEGRAM_DC_IPS.includes(ip);
}

export function guessDcId(ip: string): number | null {
  for (const [dc, ips] of Object.entries(TELEGRAM_DC_IPS)) {
    if (ips.includes(ip)) return Number(dc);
  }
  return null;
}