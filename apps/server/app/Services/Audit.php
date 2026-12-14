<?php
namespace App\Services;

use App\Support\Ctx;
use App\Support\Db;
use App\Support\Ip;
use App\Support\J;

/** 操作記錄（A.8.15 日誌、A.8.16 監控）：只新增，不提供修改與刪除；IP 遮罩後保存（A.8.11） */
final class Audit
{
    public static function log(string $action, string $message, string $target = '', mixed $detail = null, ?int $siteId = null): void
    {
        $ctx = Ctx::get();
        $sid = $siteId ?? ($ctx->site['id'] ?? null);
        if (!$ctx->sandbox || !$sid) return;
        $req = request();
        Db::exec('INSERT INTO logs (sandbox_id, site_id, type, action, user_id, user_name, ip, url, target, message, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            $ctx->sandbox['id'], $sid, 'web', $action, $ctx->user['id'] ?? null, mb_substr($ctx->user['name'] ?? '訪客', 0, 60), Ip::mask(Ip::client($req)),
            mb_substr((string) ($req->headers->get('x-panel-path') ?: $req->getRequestUri()), 0, 300), mb_substr($target, 0, 200), mb_substr($message, 0, 300),
            $detail === null ? null : J::enc($detail), J::now(),
        ]);
    }
}
