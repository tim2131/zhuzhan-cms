<?php

namespace App\Http\Controllers;

use App\Support\ApiError;
use App\Support\Ctx;

abstract class Controller
{
    protected Ctx $ctx;

    public function __construct() { $this->ctx = Ctx::get(); }

    /** JSON 請求內容（不是 JSON 或格式錯誤時給空陣列） */
    protected function in(): array
    {
        $r = request();
        if (!$r->isJson()) return [];
        $d = json_decode($r->getContent(), true);
        return is_array($d) ? $d : [];
    }

    /** 網址上的 ID：不是正整數一律當作找不到 */
    protected function id(mixed $v): int
    {
        if (!is_string($v) && !is_int($v) || !preg_match('/^[1-9]\d{0,9}$/', (string) $v)) throw ApiError::notFound();
        return (int) $v;
    }

    protected function must(string $perm): void { if (!$this->ctx->has($perm)) throw ApiError::forbidden(); }
}
