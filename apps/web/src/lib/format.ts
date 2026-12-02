export function faStatus(status: string): string {
  const map: Record<string, string> = {
    active: "فعال",
    pending: "در انتظار",
    flood: "فلود",
    limited: "محدود",
    frozen: "فریز",
    dead: "مرده",
    offline: "آفلاین",
    queued: "صف",
    running: "در حال اجرا",
    paused: "توقف موقت",
    completed: "تمام‌شده",
    failed: "ناموفق",
    cancelled: "لغو شده",
    success: "موفق",
    skipped: "رد شده",
    privacy: "حریم خصوصی",
    already: "از قبل عضو",
    ready: "آماده",
    new: "جدید",
    invited: "ادد شده",
    privacy_blocked: "بلاک پرایوسی",
    scrape: "جمع‌آوری",
    invite: "ادد",
  };
  return map[status] || status;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("fa-IR").format(n);
}

export function formatDate(value?: string | Date | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("fa-IR");
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function downloadText(filename: string, content: string, mime = "text/csv;charset=utf-8") {
  const blob = new Blob(["\uFEFF" + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}