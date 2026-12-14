<?php
namespace App\Support;

use RuntimeException;

/** API 錯誤：統一回傳 { error: { code, message, details } } */
class ApiError extends RuntimeException
{
    public function __construct(public int $status, string $message, public string $errCode = 'ERROR', public mixed $details = null)
    {
        parent::__construct($message);
    }

    public static function bad(string $msg, mixed $details = null): self { return new self(400, $msg, 'BAD_REQUEST', $details); }
    public static function unauthorized(string $msg = '請先登入'): self { return new self(401, $msg, 'UNAUTHORIZED'); }
    public static function forbidden(string $msg = '沒有權限執行此操作'): self { return new self(403, $msg, 'FORBIDDEN'); }
    public static function notFound(string $msg = '找不到資料'): self { return new self(404, $msg, 'NOT_FOUND'); }
    public static function conflict(string $msg, mixed $details = null): self { return new self(409, $msg, 'CONFLICT', $details); }

    public function toArray(): array
    {
        $e = ['code' => $this->errCode, 'message' => $this->getMessage()];
        if ($this->details !== null) $e['details'] = $this->details;
        return ['error' => $e];
    }
}
