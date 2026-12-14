<?php
namespace App\Support;

use Illuminate\Http\Request;

final class Ip
{
    /**
     * 訪客真實 IP：
     * 1. 經過 Vercel 轉送（前端網域）：Vercel 的轉送程式會帶上訪客 IP 與共用密鑰，密鑰正確才採用（無法偽造）
     * 2. 設定的 CDN 標頭
     * 3. 交給 Laravel 依信任代理判斷（Render 負載平衡器加上的 X-Forwarded-For 最右邊那一個）
     */
    public static function client(Request $r): string
    {
        $secret = (string) config('zz.edge_secret');
        $given = (string) $r->headers->get('x-zz-edge-secret', '');
        if ($secret !== '' && $given !== '' && hash_equals($secret, $given)) {
            $v = trim((string) $r->headers->get('x-zz-client-ip', ''));
            if (filter_var($v, FILTER_VALIDATE_IP)) return $v;
        }
        foreach (config('zz.client_ip_headers') as $h) {
            $v = trim((string) $r->headers->get($h, ''));
            if ($v !== '' && filter_var($v, FILTER_VALIDATE_IP)) return $v;
        }
        return (string) $r->ip();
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
