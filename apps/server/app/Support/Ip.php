<?php
namespace App\Support;

use Illuminate\Http\Request;

final class Ip
{
    /**
     * 訪客真實 IP：
     * 1. 經過 Vercel 轉送（前端網域）：Vercel 的轉送程式會帶上訪客 IP 與簽章，簽章正確且未過期才採用（無法偽造）
     * 2. 設定的 CDN 標頭
     * 3. 交給 Laravel 依信任代理判斷（Render 負載平衡器加上的 X-Forwarded-For 最右邊那一個）
     */
    public static function client(Request $r): string
    {
        $secret = (string) config('zz.edge_secret');
        $v = trim((string) $r->headers->get('x-zz-client-ip', ''));
        if ($secret !== '' && filter_var($v, FILTER_VALIDATE_IP) && self::edgeSigned($secret, $v, (string) $r->headers->get('x-zz-edge-sig', ''))) return $v;
        foreach (config('zz.client_ip_headers') as $h) {
            $v = trim((string) $r->headers->get($h, ''));
            if ($v !== '' && filter_var($v, FILTER_VALIDATE_IP)) return $v;
        }
        return (string) $r->ip();
    }

    /**
     * Vercel 轉送程式的簽章「時間.HMAC-SHA256(密鑰, 時間|IP)」：2 分鐘內有效、綁定訪客 IP。
     * 不傳密鑰本身，標頭就算被記進紀錄也無法重複利用
     */
    public static function edgeSigned(string $secret, string $ip, string $sig, ?int $now = null): bool
    {
        if (!preg_match('/^(\d{10})\.([a-f0-9]{64})$/', $sig, $m)) return false;
        if (abs(($now ?? time()) - (int) $m[1]) > 120) return false;
        return hash_equals(hash_hmac('sha256', $m[1] . '|' . $ip, $secret), $m[2]);
    }

    /** 日誌只保留遮罩後的 IP（IPv4 留前三段、IPv6 留前四段），兼顧稽核與個資（A.8.11） */
    public static function mask(?string $ip): string
    {
        if (!$ip) return '—';
        $v4 = preg_replace('/^::ffff:/', '', $ip);
        if (preg_match('/^\d+\.\d+\.\d+\.\d+$/', $v4)) return preg_replace('/\.\d+$/', '.x', $v4);
        $parts = explode(':', $ip);
        return count($parts) > 4 ? implode(':', array_slice($parts, 0, 4)) . ':…' : $ip;
    }
}
