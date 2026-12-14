<?php
namespace App\Support;

/**
 * 表單驗證：和前端（zod）同一套規則與訊息；所有錯誤一次列出，欄位錯誤放在 details。
 * 用法：$v = new V($data); $title = $v->text('title', 200, '標題', true); …; $v->done();
 * 沒帶的選填欄位回傳 null（代表「不修改」），和 JS 的 undefined 相同。
 */
final class V
{
    private array $errors = [];

    public function __construct(private array $data) {}

    public static function of(mixed $data): self { return new self(is_array($data) ? $data : []); }

    public function has(string $k): bool { return array_key_exists($k, $this->data) && $this->data[$k] !== null; }
    public function present(string $k): bool { return array_key_exists($k, $this->data); }
    public function raw(string $k): mixed { return $this->data[$k] ?? null; }

    public function fail(string $field, string $msg): void { $this->errors[$field] ??= $msg; }
    public function ok(): bool { return !$this->errors; }
    public function first(): ?string { return $this->errors ? array_values($this->errors)[0] : null; }

    /** 驗證完畢：有錯誤就回 400 */
    public function done(): void
    {
        if ($this->errors) throw ApiError::bad(implode('；', array_values($this->errors)) ?: '資料格式不正確', $this->errors);
    }

    /** 文字（去頭尾空白）；required 時空字串也算錯 */
    public function text(string $k, int $max, string $label, bool $required = false, ?string $requiredMsg = null, ?string $default = null): ?string
    {
        if (!$this->has($k)) {
            if ($required) $this->fail($k, $requiredMsg ?? "{$label}格式不正確");
            return $default;
        }
        $v = $this->data[$k];
        if (!is_string($v)) { $this->fail($k, "{$label}格式不正確"); return null; }
        $v = trim($v);
        if ($required && $v === '') { $this->fail($k, $requiredMsg ?? "請輸入{$label}"); return null; }
        if (mb_strlen($v) > $max) { $this->fail($k, "{$label}最多 {$max} 個字"); return null; }
        return $v;
    }

    /** 不去空白的字串（密碼等） */
    public function str(string $k, int $max, string $msg = '格式不正確', bool $required = false, int $min = 0, ?string $minMsg = null): ?string
    {
        if (!$this->has($k)) { if ($required) $this->fail($k, $minMsg ?? $msg); return null; }
        $v = $this->data[$k];
        if (!is_string($v)) { $this->fail($k, $msg); return null; }
        if (mb_strlen($v) < $min) { $this->fail($k, $minMsg ?? $msg); return null; }
        if (mb_strlen($v) > $max) { $this->fail($k, $msg); return null; }
        return $v;
    }

    public function bool(string $k, ?bool $default = null): ?bool
    {
        if (!$this->has($k)) return $default;
        if (!is_bool($this->data[$k])) { $this->fail($k, '格式不正確'); return null; }
        return $this->data[$k];
    }

    /** 正整數 ID；nullable 時 null 代表「清除」，用 present() 分辨有沒有帶 */
    public function id(string $k, bool $required = false, string $msg = '格式不正確'): ?int
    {
        if (!$this->has($k)) { if ($required) $this->fail($k, $msg); return null; }
        $v = $this->data[$k];
        if (!is_int($v) || $v <= 0) { $this->fail($k, $msg); return null; }
        return $v;
    }

    public function int(string $k, int $min, int $max, string $msg = '格式不正確', ?int $default = null): ?int
    {
        if (!$this->has($k)) return $default;
        $v = $this->data[$k];
        if (is_float($v) && floor($v) === $v) $v = (int) $v;
        if (!is_int($v) || $v < $min || $v > $max) { $this->fail($k, $msg); return null; }
        return $v;
    }

    public function num(string $k, float $min, float $max, string $msg = '格式不正確'): ?float
    {
        if (!$this->has($k)) return null;
        $v = $this->data[$k];
        if (!is_int($v) && !is_float($v) || $v < $min || $v > $max) { $this->fail($k, $msg); return null; }
        return (float) $v;
    }

    /** @return int[]|null */
    public function ids(string $k, int $max = 200, ?string $maxMsg = null, int $min = 0, ?string $minMsg = null, bool $required = false): ?array
    {
        if (!$this->has($k)) { if ($required) $this->fail($k, $minMsg ?? '格式不正確'); return null; }
        $v = $this->data[$k];
        if (!is_array($v) || !array_is_list($v)) { $this->fail($k, '格式不正確'); return null; }
        foreach ($v as $i => $x) if (!is_int($x) || $x <= 0) { $this->fail("{$k}.{$i}", '格式不正確'); return null; }
        if (count($v) < $min) { $this->fail($k, $minMsg ?? '格式不正確'); return null; }
        if (count($v) > $max) { $this->fail($k, $maxMsg ?? "最多 {$max} 筆"); return null; }
        return $v;
    }

    public function enum(string $k, array $values, bool $required = false, string $msg = '選項不正確', ?string $default = null): ?string
    {
        if (!$this->has($k)) { if ($required) $this->fail($k, $msg); return $default; }
        $v = $this->data[$k];
        if (!is_string($v) || !in_array($v, $values, true)) { $this->fail($k, $msg); return null; }
        return $v;
    }

    /** YYYY-MM-DD（nullable：null 代表清除） */
    public function date(string $k, string $msg = '日期格式不正確'): ?string
    {
        if (!$this->has($k)) return null;
        $v = $this->data[$k];
        if (!is_string($v) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) || !checkdate((int) substr($v, 5, 2), (int) substr($v, 8, 2), (int) substr($v, 0, 4))) { $this->fail($k, $msg); return null; }
        return $v;
    }

    /** ISO 8601 時間（含時區），回傳 UTC 的資料庫格式 */
    public function datetime(string $k, string $msg = '時間格式不正確'): ?string
    {
        if (!$this->has($k)) return null;
        $v = $this->data[$k];
        if (!is_string($v) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/', $v) || ($t = strtotime($v)) === false) { $this->fail($k, $msg); return null; }
        return gmdate('Y-m-d H:i:s', $t);
    }

    public function url(string $k, string $msg = '必須是完整的 http 或 https 網址', bool $required = false): ?string
    {
        if (!$this->has($k)) { if ($required) $this->fail($k, $msg); return null; }
        $v = $this->data[$k];
        if (!is_string($v)) { $this->fail($k, $msg); return null; }
        $v = trim($v);
        if (mb_strlen($v) > 500 || !preg_match('#^https?://\S+$#i', $v)) { $this->fail($k, $msg); return null; }
        return $v;
    }

    public function email(string $k, bool $required = true): ?string
    {
        if (!$this->has($k)) { if ($required) $this->fail($k, '電子信箱格式不正確'); return null; }
        $v = $this->data[$k];
        if (!is_string($v)) { $this->fail($k, '電子信箱格式不正確'); return null; }
        $v = strtolower(trim($v));
        if (!preg_match(Shared::EMAIL_RE, $v)) { $this->fail($k, '電子信箱格式不正確'); return null; }
        if (strlen($v) > 120) { $this->fail($k, '電子信箱最多 120 個字'); return null; }
        return $v;
    }

    public function account(string $k): ?string
    {
        $v = $this->raw($k);
        if (!is_string($v)) { $this->fail($k, '帳號至少 3 個字元'); return null; }
        $v = trim($v);
        if (strlen($v) < 3) { $this->fail($k, '帳號至少 3 個字元'); return null; }
        if (strlen($v) > 40) { $this->fail($k, '帳號最多 40 個字元'); return null; }
        if (!preg_match('/^[A-Za-z0-9._-]+$/', $v)) { $this->fail($k, '帳號只能使用英數字、點、底線、連字號'); return null; }
        return $v;
    }

    public function name(string $k): ?string { return $this->text($k, 40, '姓名', true, '請輸入姓名'); }

    public function password(string $k): ?string
    {
        $v = $this->raw($k);
        if (!is_string($v)) { $this->fail($k, '密碼至少 12 個字元'); return null; }
        $p = Shared::passwordProblems($v);
        if ($p) { $this->fail($k, '密碼' . $p[0]); return null; }
        return $v;
    }

    /** 巢狀物件 */
    public function obj(string $k): ?self
    {
        if (!$this->has($k)) return null;
        if (!is_array($this->data[$k]) || (array_is_list($this->data[$k]) && $this->data[$k] !== [])) { $this->fail($k, '格式不正確'); return null; }
        return new self($this->data[$k]);
    }

    /** 把巢狀驗證的錯誤併進來（欄位加上前綴） */
    public function merge(string $prefix, self $child): void
    {
        foreach ($child->errors as $f => $m) $this->fail("{$prefix}.{$f}", $m);
    }

    /** 編輯器內容 {html, css} */
    public function body(string $k): ?array
    {
        if (!$this->has($k)) return null;
        $b = $this->obj($k);
        if (!$b) return null;
        $html = $b->str('html', 500_000, '內容太長（最多 50 萬字元）', true);
        $css = $b->has('css') ? $b->str('css', 100_000, '樣式最多 100000 個字') : '';
        $this->merge($k, $b);
        return $html === null || $css === null ? null : ['html' => $html, 'css' => $css];
    }
}
