<?php
namespace App\Support;

/** 依檔案內容判斷格式（不相信瀏覽器給的類型），並檢查副檔名是否對得上（A.8.7 防範惡意軟體、A.8.26） */
final class FileType
{
    private static function at(string $b, int $from, int $len): string { return substr($b, $from, $len); }

    public static function sniff(string $b): string
    {
        if (str_starts_with($b, "\xFF\xD8\xFF")) return 'image/jpeg';
        if (str_starts_with($b, "\x89PNG\r\n\x1A\n")) return 'image/png';
        if (in_array(self::at($b, 0, 6), ['GIF87a', 'GIF89a'], true)) return 'image/gif';
        if (self::at($b, 0, 4) === 'RIFF' && self::at($b, 8, 4) === 'WEBP') return 'image/webp';
        if (self::at($b, 0, 4) === 'RIFF' && self::at($b, 8, 4) === 'WAVE') return 'audio/wav';
        if (self::at($b, 0, 2) === 'BM') return 'image/bmp';
        if (self::at($b, 0, 5) === '%PDF-') return 'application/pdf';
        if (str_starts_with($b, "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1")) return 'application/msword';
        if (str_starts_with($b, "PK\x03\x04")) {
            // Office、OpenDocument 都是 zip：從檔案內的路徑判斷是哪一種
            $head = substr($b, 0, 64 * 1024);
            if (str_contains($head, 'word/')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
            if (str_contains($head, 'xl/')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            if (str_contains($head, 'ppt/')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
            if (str_contains($head, 'application/vnd.oasis.opendocument.text')) return 'application/vnd.oasis.opendocument.text';
            if (str_contains($head, 'application/vnd.oasis.opendocument.spreadsheet')) return 'application/vnd.oasis.opendocument.spreadsheet';
            return 'application/zip';
        }
        if (str_starts_with($b, "Rar!\x1A\x07")) return 'application/vnd.rar';
        // AAC（ADTS）：同步碼 12 個 1、layer 欄位是 00；MP3 的 layer 不是 00
        if (strlen($b) > 1 && ord($b[0]) === 0xFF && (ord($b[1]) & 0xF6) === 0xF0) return 'audio/aac';
        if (self::at($b, 0, 3) === 'ID3' || (strlen($b) > 1 && ord($b[0]) === 0xFF && (ord($b[1]) & 0xE0) === 0xE0)) return 'audio/mpeg';
        if (self::at($b, 4, 4) === 'ftyp') return str_starts_with(self::at($b, 8, 4), 'M4A') ? 'audio/mp4' : 'video/mp4';
        if (str_starts_with($b, "\x1A\x45\xDF\xA3")) return 'video/webm';
        // 文字檔：合法 UTF-8 且沒有 NUL；看起來像 HTML、SVG、腳本的一律不收
        $sample = substr($b, 0, 8192);
        if (!str_contains($sample, "\0")) {
            if (preg_match('/<svg|<\?xml/i', $sample)) return 'image/svg+xml';
            if (preg_match('/<(html|script|iframe|body|!doctype)/i', $sample)) return 'text/html';
            // 取樣可能剛好切在多位元組字元中間：去掉結尾不完整的位元組再檢查
            if (mb_check_encoding(preg_replace('/[\x80-\xFF]{1,3}$/', '', $sample), 'UTF-8')) return 'text/plain';
        }
        return 'application/octet-stream';
    }

    /** @return array{ok:true,mime:string}|array{ok:false,message:string} */
    public static function check(string $b, string $filename): array
    {
        if (!preg_match('/\.([A-Za-z0-9]{1,5})$/', $filename, $m)) return ['ok' => false, 'message' => '檔名沒有副檔名，請確認檔案後再上傳'];
        $ext = strtolower($m[1]);
        $mime = self::sniff($b);
        $type = null;
        foreach (Shared::c('uploadTypes') as $t) if ($t['mime'] === $mime) { $type = $t; break; }
        if (!$type) return ['ok' => false, 'message' => "檔案格式不被支援（判斷為 {$mime}）"];
        if (!in_array($ext, $type['ext'], true)) return ['ok' => false, 'message' => "副檔名與內容不符：內容是 {$mime}，副檔名卻是 .{$ext}"];
        return ['ok' => true, 'mime' => $mime];
    }

    /** 圖片寬高（只讀檔頭） */
    public static function imageSize(string $b, string $mime): ?array
    {
        $u = fn (string $f, int $o, int $n) => strlen($b) >= $o + $n ? unpack($f, substr($b, $o, $n))[1] : null;
        if ($mime === 'image/png') { $w = $u('N', 16, 4); $h = $u('N', 20, 4); return $w ? ['width' => $w, 'height' => $h] : null; }
        if ($mime === 'image/gif') { $w = $u('v', 6, 2); $h = $u('v', 8, 2); return $w ? ['width' => $w, 'height' => $h] : null; }
        if ($mime === 'image/webp') {
            $kind = self::at($b, 12, 4);
            if ($kind === 'VP8 ' && ($w = $u('v', 26, 2)) !== null) return ['width' => $w & 0x3FFF, 'height' => $u('v', 28, 2) & 0x3FFF];
            if ($kind === 'VP8L' && ($n = $u('V', 21, 4)) !== null) return ['width' => ($n & 0x3FFF) + 1, 'height' => (($n >> 14) & 0x3FFF) + 1];
            if ($kind === 'VP8X' && strlen($b) >= 30) {
                $w = ord($b[24]) | (ord($b[25]) << 8) | (ord($b[26]) << 16);
                $h = ord($b[27]) | (ord($b[28]) << 8) | (ord($b[29]) << 16);
                return ['width' => $w + 1, 'height' => $h + 1];
            }
        }
        if ($mime === 'image/jpeg') {
            $i = 2; $len = strlen($b);
            while ($i + 9 < $len) {
                if (ord($b[$i]) !== 0xFF) return null;
                $marker = ord($b[$i + 1]);
                $seg = $u('n', $i + 2, 2);
                if ($marker >= 0xC0 && $marker <= 0xCF && !in_array($marker, [0xC4, 0xC8, 0xCC], true)) return ['height' => $u('n', $i + 5, 2), 'width' => $u('n', $i + 7, 2)];
                $i += 2 + $seg;
            }
        }
        return null;
    }
}
